"""Private spaces: people ask to join, and any of its keepers lets them in.

Anyone can find a private space and read its name and description; what's said there, who is in it and its rooms are
for its members. Someone a keeper invited can walk straight in: the keeper has already said yes.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from sqlalchemy import delete, exists, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, conflict, not_found
from app.modules.accounts.models import User, UserStatus
from app.modules.accounts.people import people_by_id
from app.modules.safety.models import SpaceRemoval
from app.modules.spaces import gathering
from app.modules.spaces.models import Space, SpaceAsk, SpaceKeeper, SpaceMember
from app.modules.spaces.schemas import AskIn, WantsInOut
from app.modules.updates import service as updates
from app.modules.updates.models import Update

ASK_AGAIN = timedelta(days=7)  # after a "not now"


def _now() -> datetime:
    return datetime.now(UTC)


async def keeper_ids(db: AsyncSession, space: Space) -> set[uuid.UUID]:
    """Who answers: its starter and its keepers."""
    ids = set(await db.scalars(select(SpaceKeeper.user_id).where(SpaceKeeper.space_id == space.id)))
    return ids | ({space.created_by} if space.created_by else set())


async def mine(
    db: AsyncSession, user_id: uuid.UUID, space_ids: list[uuid.UUID]
) -> dict[uuid.UUID, Literal["waiting", "not_now"]]:
    if not space_ids:
        return {}
    rows = await db.scalars(
        select(SpaceAsk).where(SpaceAsk.user_id == user_id, SpaceAsk.space_id.in_(space_ids))
    )
    return {
        a.space_id: "not_now" if a.not_now_at else "waiting"
        for a in rows
        if a.not_now_at is None or a.not_now_at > _now() - ASK_AGAIN
    }


async def invited(db: AsyncSession, user_id: uuid.UUID, spaces: list[Space]) -> set[uuid.UUID]:
    """Which of these private spaces a keeper invited them to."""
    if not spaces:
        return set()
    rows = await db.execute(
        select(Update.data["space"].astext, Update.data["by"].astext).where(
            Update.user_id == user_id,
            Update.kind == "space_invite",
            Update.data["space"].astext.in_([s.slug for s in spaces]),
        )
    )
    by: dict[str, set[str]] = {}
    for slug, who in rows.all():
        by.setdefault(slug, set()).add(who)
    return {
        s.id
        for s in spaces
        if s.slug in by and by[s.slug] & {str(k) for k in await keeper_ids(db, s)}
    }


async def may_walk_in(db: AsyncSession, space: Space, user_id: uuid.UUID) -> bool:
    return space.created_by == user_id or space.id in await invited(db, user_id, [space])


async def ask(db: AsyncSession, me: User, space: Space, body: AskIn) -> None:
    """Joins the asks and tells its keepers. Asking twice changes the words, and tells nobody again."""
    if not space.private:
        raise conflict("not_private", "You can just join this one.")
    if await db.get(SpaceMember, (space.id, me.id)):
        return
    gone = await db.get(SpaceRemoval, (space.id, me.id))
    if gone is not None:
        if gone.upheld_at is not None:
            raise not_found("We could not find that space.")
        raise AppError("removed", "You were removed from this space.", 403)
    if space.rules and not body.agree_rules:
        raise conflict("rules_unagreed", "This space has house rules. Read them, then ask.")
    before = await db.get(SpaceAsk, (space.id, me.id))
    if before is not None and before.not_now_at and before.not_now_at > _now() - ASK_AGAIN:
        raise conflict("ask_later", "Not just now. You can ask again in a few days.")
    fresh = before is None or before.not_now_at is not None
    values: dict[str, Any] = {
        "words": body.words,
        "shown": body.shown,
        "joined_via": body.via,
        "not_now_at": None,
        **({"created_at": _now()} if fresh else {}),
    }
    await db.execute(
        insert(SpaceAsk)
        .values(space_id=space.id, user_id=me.id, **values)
        .on_conflict_do_update(index_elements=["space_id", "user_id"], set_=values)
    )
    if fresh:
        await _tell_keepers(db, space)
    await db.commit()


async def _waiting_rows(db: AsyncSession, space_id: uuid.UUID) -> list[SpaceAsk]:
    return list(
        await db.scalars(
            select(SpaceAsk)
            .join(User, User.id == SpaceAsk.user_id)
            .where(
                SpaceAsk.space_id == space_id,
                SpaceAsk.not_now_at.is_(None),
                User.status == UserStatus.ACTIVE,
            )
            .order_by(SpaceAsk.created_at)
            .limit(200)
        )
    )


async def waiting(db: AsyncSession, space_id: uuid.UUID) -> list[WantsInOut]:
    """Who is asking, the longest wait first."""
    rows = await _waiting_rows(db, space_id)
    people = await people_by_id(db, {a.user_id for a in rows})
    return [
        WantsInOut(person=people[a.user_id], words=a.words, at=a.created_at)
        for a in rows
        if a.user_id in people
    ]


async def _tell_keepers(db: AsyncSession, space: Space, *, anew: bool = True) -> None:
    """One line under each keeper's bell per space, however many are asking: the latest, "and others"."""
    old = _lines(space)
    if anew:
        await db.execute(delete(Update).where(old))
    rows = await _waiting_rows(db, space.id)
    if not rows:
        await db.execute(delete(Update).where(old))
        return
    if not anew:
        return
    last = await db.get(User, rows[-1].user_id)
    for k in await keeper_ids(db, space):
        updates.tell(
            db,
            k,
            "space_ask",
            who=last.display_name if last else None,
            by=str(last.id) if last else None,
            more=True if len(rows) > 1 else None,
            space=space.slug,
            title=space.title,
        )


def _lines(space: Space) -> Any:
    return (Update.kind == "space_ask") & (Update.data["space"].astext == space.slug)


async def _let_in(db: AsyncSession, space: Space, asks: list[SpaceAsk]) -> None:
    for a in asks:
        await db.execute(
            insert(SpaceMember)
            .values(space_id=space.id, user_id=a.user_id, shown=a.shown, joined_via=a.joined_via)
            .on_conflict_do_nothing()
        )
        updates.tell(db, a.user_id, "space_let_in", space=space.slug, title=space.title)
        await db.delete(a)
    await db.flush()
    await gathering.joined(db, space)


async def answer(db: AsyncSession, space: Space, people: list[uuid.UUID], yes: bool) -> None:
    """A keeper's yes or "not now" to some of those asking. Someone answered already is left out."""
    asks = list(
        await db.scalars(
            select(SpaceAsk).where(
                SpaceAsk.space_id == space.id,
                SpaceAsk.user_id.in_(people),
                SpaceAsk.not_now_at.is_(None),
                ~exists().where(
                    SpaceRemoval.space_id == space.id, SpaceRemoval.user_id == SpaceAsk.user_id
                ),
            )
        )
    )
    if yes:
        await _let_in(db, space, asks)
    else:
        for a in asks:
            a.not_now_at = _now()
            updates.tell(db, a.user_id, "space_not_now", space=space.slug, title=space.title)
        await db.flush()
    await _tell_keepers(db, space, anew=False)
    await db.commit()


async def let_everyone_in(db: AsyncSession, space: Space) -> None:
    """The space became public. The caller commits."""
    await _let_in(db, space, await _waiting_rows(db, space.id))
    await db.execute(delete(SpaceAsk).where(SpaceAsk.space_id == space.id))
    await db.execute(delete(Update).where(_lines(space)))


async def forget(db: AsyncSession, space: Space, user_id: uuid.UUID) -> None:
    """They're in, or took it back. The caller commits."""
    a = await db.get(SpaceAsk, (space.id, user_id))
    if a is not None and a.not_now_at is None:
        await db.delete(a)
        await db.flush()
        await _tell_keepers(db, space, anew=False)


async def sweep(db: AsyncSession) -> int:
    old = SpaceAsk.not_now_at < _now() - ASK_AGAIN
    unanswered = SpaceAsk.not_now_at.is_(None) & (SpaceAsk.created_at < _now() - timedelta(days=90))
    gone = await db.execute(delete(SpaceAsk).where(or_(old, unanswered)))
    await db.commit()
    return int(getattr(gone, "rowcount", 0) or 0)
