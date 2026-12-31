"""Spaces: who is in which, joining and leaving, and starting new ones."""

import re
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import and_, delete, exists, func, or_, select
from sqlalchemy import update as change
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.errors import AppError, conflict, not_found
from app.modules.accounts.models import User
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.limits import service as limits_service
from app.modules.media import service as media
from app.modules.posts.models import Post
from app.modules.rooms.models import Room
from app.modules.safety.models import SpaceRemoval
from app.modules.safety.rules import kept_apart
from app.modules.spaces import asking, gathering
from app.modules.spaces.known import all_known, known_in
from app.modules.spaces.models import Space, SpaceKeeper, SpaceMember
from app.modules.spaces.schemas import (
    AdminSpaceOut,
    AskingOut,
    CreateSpaceIn,
    Keeper,
    Rule,
    SaidNo,
    SpaceOut,
    UpdateSpaceIn,
)
from app.modules.teamlog import service as teamlog
from app.modules.topics import service as topics
from app.modules.updates.models import Update
from app.search import closeness, matches


def slugify(title: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return s[:40].strip("-")


async def get_by_slug(db: AsyncSession, slug: str) -> Space:
    space = await db.scalar(select(Space).where(Space.slug == slug))
    if space is None:
        raise not_found("We could not find that space.")
    return space


async def get_open(db: AsyncSession, slug: str) -> Space:
    """One that isn't open is nobody's business but its starter's and the team's."""
    space = await get_by_slug(db, slug)
    if space.status != "open":
        raise not_found("We could not find that space.")
    return space


async def is_member(db: AsyncSession, space_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    return bool(
        await db.scalar(
            select(exists().where(SpaceMember.space_id == space_id, SpaceMember.user_id == user_id))
        )
    )


async def member_ids_open(db: AsyncSession, user_id: uuid.UUID) -> list[uuid.UUID]:
    """The open spaces this person is in (what their feed reads from)."""
    rows = await db.scalars(
        select(Space.id)
        .join(SpaceMember, SpaceMember.space_id == Space.id)
        .where(SpaceMember.user_id == user_id, Space.status == "open")
    )
    return list(rows)


async def _members(db: AsyncSession, space_id: uuid.UUID) -> int:
    return int(
        await db.scalar(
            select(func.count()).select_from(SpaceMember).where(SpaceMember.space_id == space_id)
        )
        or 0
    )


async def _keepers(db: AsyncSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, list[User]]:
    rows = await db.execute(
        select(SpaceKeeper.space_id, User)
        .join(User, User.id == SpaceKeeper.user_id)
        .where(SpaceKeeper.space_id.in_(ids), User.status != "pending_deletion")
        .order_by(SpaceKeeper.added_at)
    )
    out: dict[uuid.UUID, list[User]] = {}
    for sid, u in rows.all():
        out.setdefault(sid, []).append(u)
    return out


async def _out(
    db: AsyncSession, spaces: list[Space], user_id: uuid.UUID, staff: bool = False
) -> list[SpaceOut]:
    # spaces whose keepers said no to this person are gone for them
    shut = (
        set(
            await db.scalars(
                select(SpaceRemoval.space_id).where(
                    SpaceRemoval.user_id == user_id,
                    SpaceRemoval.upheld_at.is_not(None),
                    SpaceRemoval.space_id.in_([s.id for s in spaces]),
                )
            )
        )
        if spaces
        else set()
    )
    spaces = [s for s in spaces if s.id not in shut]
    if not spaces:
        return []
    ids = [s.id for s in spaces]
    mine = set(
        await db.scalars(
            select(SpaceMember.space_id).where(
                SpaceMember.user_id == user_id, SpaceMember.space_id.in_(ids)
            )
        )
    )
    now = datetime.now(UTC)
    # live: a room is on right now; fresh: someone else posted in the last day, since you last looked
    live = set(
        await db.scalars(
            select(Room.space_id).where(
                Room.space_id.in_(ids),
                Room.closing_at.is_(None),
                or_(Room.starts_at.is_(None), Room.starts_at <= now),
            )
        )
    )
    fresh = set(
        await db.scalars(
            select(Post.space_id)
            .outerjoin(
                SpaceMember,
                and_(SpaceMember.space_id == Post.space_id, SpaceMember.user_id == user_id),
            )
            .where(
                Post.space_id.in_(ids),
                Post.author_id != user_id,
                ~kept_apart(user_id, Post.author_id),
                or_(SpaceMember.seen_at.is_(None), Post.created_at > SpaceMember.seen_at),
                Post.private.is_(False),
                Post.removed_at.is_(None),
                Post.created_at > now - timedelta(days=1),
            )
        )
    )
    covers = await media.covers(db, ids)
    pictures = await media.covers(db, ids, picture=True)
    photos = await media.galleries(db, ids)
    keepers = await _keepers(db, ids)
    about = await topics.for_spaces(db, ids)
    own = await topics.space_own(db, ids)
    knows = await known_in(db, user_id, ids)
    shown = set(
        await db.scalars(
            select(SpaceMember.space_id).where(
                SpaceMember.user_id == user_id, SpaceMember.space_id.in_(ids), SpaceMember.shown
            )
        )
    )
    private = [s for s in spaces if s.private and s.id not in mine]
    asked = await asking.mine(db, user_id, [s.id for s in private])
    invited = await asking.invited(db, user_id, private)
    needs = await gathering.needs(db, spaces)
    out = []
    for s in spaces:
        kept_by = keepers.get(s.id, [])
        starter = s.created_by == user_id
        out.append(
            SpaceOut(
                id=s.slug,
                title=s.title,
                initial=s.initial,
                colour=s.colour,
                about=s.about,
                status=s.status,
                no=SaidNo(reason=s.no_reason, words=s.no_words)
                if s.no_reason and (staff or starter)
                else None,
                joined=s.id in mine,
                mine=s.created_by == user_id,
                private=s.private,
                gathering=s.gathering,
                opens_with=(s.opens_with or 0) if s.gathering else 0,
                needs=needs.get(s.id, 0),
                asked=asked.get(s.id),
                invited=s.id in invited,
                live=s.id in live and (not s.private or s.id in mine),
                fresh=s.id in fresh and (not s.private or s.id in mine),
                rules=[Rule(**r) for r in s.rules or []],
                cover=covers.get(s.id),
                picture=pictures.get(s.id),
                photos=photos.get(s.id, []),
                keepers=[Keeper(name=u.display_name, handle=f"@{u.handle}") for u in kept_by],
                can_edit=staff or starter or any(u.id == user_id for u in kept_by),
                can_delete=staff or (starter and s.status != "open"),
                topics=about.get(s.id, []),
                own_topics=own.get(s.id, [])
                if staff or starter or any(u.id == user_id for u in kept_by)
                else [],
                new_title=s.new_title
                if staff or starter or any(u.id == user_id for u in kept_by)
                else None,
                shown=s.id in shown,
                known=knows.get(s.id, ([], False))[0],
                known_more=knows.get(s.id, ([], False))[1],
            )
        )
    return out


async def list_spaces(
    db: AsyncSession, user_id: uuid.UUID, *, joined: bool, staff: bool = False
) -> list[SpaceOut]:
    q = select(Space).where(Space.status == "open")
    if joined:
        q = q.join(
            SpaceMember, and_(SpaceMember.space_id == Space.id, SpaceMember.user_id == user_id)
        )
    rows = await db.scalars(q.order_by(Space.sort_order, Space.title))
    return await _out(db, list(rows), user_id, staff)


async def discover(
    db: AsyncSession, user_id: uuid.UUID, q: str, staff: bool = False
) -> list[SpaceOut]:
    """Spaces you could join, and the ones you started that aren't open yet. Yours first."""
    in_it = exists().where(SpaceMember.space_id == Space.id, SpaceMember.user_id == user_id)
    query = select(Space).where(
        or_(
            and_(Space.status == "open", ~in_it),
            and_(Space.status != "open", Space.created_by == user_id),
        )
    )
    t = q.strip()
    if t:
        query = query.where(matches(t, Space.title, Space.about))
    rows = list(await db.scalars(query.order_by(Space.title).limit(100)))
    shared = await topics.overlap(db, user_id, [s.id for s in rows])
    by_slug = {s.slug: shared.get(s.id, 0) for s in rows}
    out = await _out(db, rows, user_id, staff)
    # yours first, then the ones about what you're interested in
    out.sort(key=lambda s: (not s.mine, not s.joined, -by_slug.get(s.id, 0), s.title.lower()))
    return out


async def for_you(
    db: AsyncSession, user_id: uuid.UUID, staff: bool = False, limit: int = 8
) -> list[SpaceOut]:
    """Spaces you're not in yet, the ones about your interests first, then the liveliest (posts in the
    last two weeks). With no interests picked, simply the liveliest."""
    in_it = exists().where(SpaceMember.space_id == Space.id, SpaceMember.user_id == user_id)
    rows = list(
        await db.scalars(
            select(Space)
            .where(Space.status == "open", ~in_it)
            .order_by(Space.sort_order)
            .limit(200)
        )
    )
    if not rows:
        return []
    ids = [s.id for s in rows]
    shared = await topics.overlap(db, user_id, ids)
    since = datetime.now(UTC) - timedelta(days=14)
    lively = dict(
        (
            await db.execute(
                select(Post.space_id, func.count())
                .where(
                    Post.space_id.in_(ids),
                    ~Post.private,
                    Post.removed_at.is_(None),
                    Post.created_at > since,
                )
                .group_by(Post.space_id)
            )
        ).all()
    )
    rows.sort(key=lambda s: (-shared.get(s.id, 0), -lively.get(s.id, 0), s.sort_order))
    return await _out(db, rows[:limit], user_id, staff)


async def search(
    db: AsyncSession, user_id: uuid.UUID, q: str, staff: bool = False
) -> list[SpaceOut]:
    """Every space whose name or description matches, spelling forgiven: yours first, then ones you could
    join; the closest match first within each."""
    t = q.strip()
    if not t:
        return []
    rows = list(
        await db.scalars(
            select(Space)
            .where(
                matches(t, Space.title, Space.about),
                or_(Space.status == "open", Space.created_by == user_id),
            )
            .order_by(closeness(t, Space.title).desc(), Space.title)
            .limit(30)
        )
    )
    rank = {s.slug: i for i, s in enumerate(rows)}
    out = await _out(db, rows, user_id, staff)
    out.sort(key=lambda s: (not s.joined, rank.get(s.id, 0)))
    return out


async def _seen(
    db: AsyncSession, user_id: uuid.UUID, slug: str, staff: bool
) -> tuple[Space, SpaceRemoval | None]:
    """The space, if it's there for you."""
    space = await get_by_slug(db, slug)
    gone = await db.get(SpaceRemoval, (space.id, user_id))
    hidden = space.status != "open" and not staff and space.created_by != user_id
    if hidden or (gone is not None and gone.upheld_at is not None):
        raise not_found("We could not find that space.")
    return space, gone


async def friends(
    db: AsyncSession, user_id: uuid.UUID, slug: str, staff: bool = False
) -> list[PersonOut]:
    space, _ = await _seen(db, user_id, slug, staff)
    return await all_known(db, user_id, space.id)


async def one(db: AsyncSession, user_id: uuid.UUID, slug: str, staff: bool = False) -> SpaceOut:
    """One space, joined or not: what you see before deciding to join."""
    space, gone = await _seen(db, user_id, slug, staff)
    out = (await _out(db, [space], user_id, staff))[0]
    if gone is not None:
        out.removed = "asked" if gone.appealed_at else "removed"
    if space.created_by == user_id or await is_keeper(db, space.id, user_id):
        out.asking = await _asking(db, space.id)
        out.wants_in = await asking.waiting(db, space.id)
    return out


async def _asking(db: AsyncSession, space_id: uuid.UUID) -> list[AskingOut]:
    """People removed from this space who asked to come back and are waiting, oldest ask first."""
    rows = list(
        await db.scalars(
            select(SpaceRemoval)
            .where(
                SpaceRemoval.space_id == space_id,
                SpaceRemoval.appealed_at.is_not(None),
                SpaceRemoval.upheld_at.is_(None),
            )
            .order_by(SpaceRemoval.appealed_at)
        )
    )
    people = await people_by_id(db, {r.user_id for r in rows})
    return [
        AskingOut(
            person=people[r.user_id], words=r.appeal or "", reason=r.note, removed_at=r.created_at
        )
        for r in rows
        if r.user_id in people
    ]


async def join(
    db: AsyncSession,
    user_id: uuid.UUID,
    slug: str,
    agree_rules: bool = False,
    via: str | None = None,
    shown: bool = False,
) -> None:
    settings = get_settings()
    space = await get_open(db, slug)
    if await is_member(db, space.id, user_id):
        return
    gone = await db.get(SpaceRemoval, (space.id, user_id))
    if gone is not None and gone.upheld_at is not None:
        raise not_found("We could not find that space.")
    if gone is not None:
        raise AppError("removed", "You were removed from this space.", 403)
    if space.private and not await asking.may_walk_in(db, space, user_id):
        raise AppError("ask_first", "Ask to join this space first.", 403)
    if space.rules and not agree_rules:
        raise conflict("rules_unagreed", "This space has house rules. Read them, then join.")
    if len(await member_ids_open(db, user_id)) >= settings.space_cap:
        raise conflict(
            "space_cap",
            f"You are in {settings.space_cap} spaces. Leave one first so each stays meaningful.",
        )
    db.add(SpaceMember(space_id=space.id, user_id=user_id, joined_via=via, shown=shown))
    await asking.forget(db, space, user_id)
    await gathering.joined(db, space, user_id)
    await db.commit()


async def seen(db: AsyncSession, user_id: uuid.UUID, slugs: list[str]) -> None:
    """You've looked at what's posted in these: no dot until something newer."""
    await db.execute(
        change(SpaceMember)
        .where(
            SpaceMember.user_id == user_id,
            SpaceMember.space_id.in_(select(Space.id).where(Space.slug.in_(slugs))),
        )
        .values(seen_at=func.now())
    )
    await db.commit()


async def show(db: AsyncSession, user_id: uuid.UUID, slug: str, on: bool) -> None:
    """Whether your friends can see you're in this space."""
    space = await get_by_slug(db, slug)
    you = await db.get(SpaceMember, (space.id, user_id))
    if you is None:
        raise not_found("We could not find that space.")
    you.shown = on
    await db.commit()


async def leave(db: AsyncSession, user_id: uuid.UUID, slug: str) -> list[uuid.UUID]:
    """Out of the space and its rooms. Answers with the rooms this changed."""
    from app.modules.rooms import service as rooms

    space = await get_by_slug(db, slug)
    if space.status != "open" and space.created_by == user_id:
        raise conflict("starter", "You started this space, so you stay until it opens.")
    await db.execute(
        delete(SpaceMember).where(SpaceMember.space_id == space.id, SpaceMember.user_id == user_id)
    )
    changed = await rooms.out_of_space(db, user_id, space.id)
    await db.commit()
    return changed


async def create(
    db: AsyncSession,
    user_id: uuid.UUID,
    body: CreateSpaceIn,
    staff: bool = False,
    *,
    opens: bool = True,
) -> Space:
    """Start a space: it opens straight away, or (`opens` false) waits for the team. The caller commits."""
    settings = get_settings()
    if len(body.title) < 3:
        raise AppError("title_short", "Give it a name of at least 3 letters.", 422)
    slug = slugify(body.title)
    if len(slug) < 2:
        raise AppError("title_short", "Give it a name with some letters or numbers in it.", 422)
    taken = await db.scalar(
        select(
            exists().where(or_(Space.slug == slug, func.lower(Space.title) == body.title.lower()))
        )
    )
    if taken:
        raise conflict("title_taken", "There is already a space with that name.")
    waiting = await db.scalar(
        select(func.count())
        .select_from(Space)
        .where(Space.created_by == user_id, Space.status != "open")
    )
    if not staff and (waiting or 0) >= settings.spaces_waiting_per_person:
        raise conflict(
            "too_many_waiting", "Wait for an answer on one of yours before starting another."
        )
    space = Space(
        slug=slug,
        title=body.title,
        initial="" if body.ours else body.mark or body.title[0].upper(),
        colour=body.colour,
        about=body.about,
        rules=[r.model_dump() for r in body.rules],
        private=body.private,
        status="open" if opens else "waiting",
        opened_at=datetime.now(UTC) if opens else None,
        created_by=user_id,
    )
    try:
        async with db.begin_nested():
            db.add(space)
    except IntegrityError as err:  # two at once with the same name
        raise conflict("title_taken", "There is already a space with that name.") from err
    # whoever starts a space is in it and looks after it, a team member included
    db.add(SpaceMember(space_id=space.id, user_id=user_id))
    db.add(SpaceKeeper(space_id=space.id, user_id=user_id, added_by=user_id))
    if body.topics:
        await topics.set_for_space(db, space.id, body.topics)
    if body.own_topics:
        await topics.set_space_own(db, user_id, space.id, body.own_topics)
    looks = {"cover": body.cover, "picture": body.picture}
    await media.set_space_photos(db, user_id, space.id, {k: v for k, v in looks.items() if v})
    if body.photos:
        await media.set_gallery(
            db, user_id, space.id, body.photos, await limits_service.get(db, "space_photos")
        )
    if opens and not staff:
        await gathering.starts(db, space)
    return space


async def is_keeper(db: AsyncSession, space_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    return bool(
        await db.scalar(
            select(exists().where(SpaceKeeper.space_id == space_id, SpaceKeeper.user_id == user_id))
        )
    )


async def _editable(db: AsyncSession, user_id: uuid.UUID, slug: str, staff: bool) -> Space:
    space = await get_by_slug(db, slug)
    if not (staff or space.created_by == user_id or await is_keeper(db, space.id, user_id)):
        raise AppError("not_yours", "Only the people who look after this space can change it.", 403)
    return space


async def update(
    db: AsyncSession, user_id: uuid.UUID, slug: str, body: UpdateSpaceIn, staff: bool = False
) -> None:
    """Its starter, a keeper or the team edits a space. The slug (its address) stays the same.
    A new name for an open space waits for the team, unless approving is off."""
    from app.modules.spaces import approving

    space = await _editable(db, user_id, slug, staff)
    sent = body.model_fields_set
    renames = False
    if body.title is not None and body.title != space.title:
        taken = await db.scalar(
            select(
                exists().where(func.lower(Space.title) == body.title.lower(), Space.id != space.id)
            )
        )
        if taken:
            raise conflict("title_taken", "There is already a space with that name.")
        renames = True
    if body.about is not None:
        space.about = body.about
    if body.colour is not None:
        space.colour = body.colour
    if renames and space.status == "open" and not staff and await approving.is_on(db):
        assert body.title is not None
        if body.mark == body.title[:1].upper():  # its first letter: that changes with the name
            body.mark = None
        if body.title != space.new_title:
            await approving.ask_name(db, space, user_id, body.title)
    elif body.title is not None:  # said at once, or back to the name it has
        space.title = body.title
        await approving.name_settled(db, space)
    if body.ours:
        space.initial = ""
    elif body.mark is not None:
        space.initial = body.mark
    if body.rules is not None:
        space.rules = [r.model_dump() for r in body.rules]
    if body.private is not None and body.private != space.private:
        space.private = body.private
        if not body.private:  # anyone can join now, so whoever was asking is in
            await asking.let_everyone_in(db, space)
    if body.topics is not None:
        await topics.set_for_space(db, space.id, body.topics)
    if body.own_topics is not None:
        await topics.set_space_own(db, user_id, space.id, body.own_topics)
    looks = {"cover": body.cover, "picture": body.picture}
    dropped = await media.set_space_photos(
        db, user_id, space.id, {k: v for k, v in looks.items() if k in sent}
    )
    if body.photos is not None:
        dropped += await media.set_gallery(
            db, user_id, space.id, body.photos, await limits_service.get(db, "space_photos")
        )
    await db.commit()
    if dropped:
        await media.purge_rows(db, dropped)


async def remove(db: AsyncSession, user_id: uuid.UUID, slug: str, staff: bool = False) -> None:
    """A starter deletes their space only before it opens: once open, other people's posts live there.
    The Niamind team can delete any space, with everything in it."""
    space = await get_by_slug(db, slug)
    if not staff and space.created_by != user_id:
        raise AppError("not_yours", "Only the person who started this space can delete it.", 403)
    if not staff and space.status == "open":
        raise conflict(
            "space_open",
            "Once a space is open, it holds other people's posts, so it can't be deleted. You can still edit it.",
        )
    await media.purge_space_media(db, space.id)
    await db.execute(
        delete(Update).where(
            Update.kind.in_(("space_asked", "space_name_asked", "space_ask")),
            Update.data["space"].astext == space.slug,
        )
    )
    await db.delete(space)
    await db.commit()


# --- the Niamind team -----------------------------------------------------------------------------


async def admin_list(db: AsyncSession, user_id: uuid.UUID) -> list[AdminSpaceOut]:
    """Every space, open or not, with how many people and posts are in each."""
    spaces = list(await db.scalars(select(Space).order_by(Space.title)))
    base = await _out(db, spaces, user_id, staff=True)
    ids = [s.id for s in spaces]
    members = dict(
        (
            await db.execute(
                select(SpaceMember.space_id, func.count())
                .where(SpaceMember.space_id.in_(ids))
                .group_by(SpaceMember.space_id)
            )
        ).all()
    )
    posts = dict(
        (
            await db.execute(
                select(Post.space_id, func.count())
                .where(Post.space_id.in_(ids), Post.removed_at.is_(None))
                .group_by(Post.space_id)
            )
        ).all()
    )
    from_page = dict(
        (
            await db.execute(
                select(SpaceMember.space_id, func.count())
                .where(SpaceMember.space_id.in_(ids), SpaceMember.joined_via == "page")
                .group_by(SpaceMember.space_id)
            )
        ).all()
    )
    who = {i for s in spaces for i in (s.created_by, s.new_title_by) if i}
    starters = await people_by_id(db, who)
    return [
        AdminSpaceOut(
            **o.model_dump(),
            member_count=members.get(s.id, 0),
            post_count=posts.get(s.id, 0),
            from_page=from_page.get(s.id, 0),
            started_by=starters.get(s.created_by) if s.created_by else None,
            asked_at=s.asked_at,
            renamed_by=starters.get(s.new_title_by) if s.new_title_by else None,
            renamed_at=s.new_title_at,
        )
        for s, o in zip(spaces, base, strict=True)
    ]


async def _by_handle(db: AsyncSession, handle: str) -> User:
    h = handle.strip().lstrip("@").lower()
    user = await db.scalar(select(User).where(User.handle == h))
    if user is None:
        raise not_found("Nobody has that handle.")
    return user


async def note_keeper(db: AsyncSession, by: User, space: Space, handle: str, *, on: bool) -> None:
    """For the team's log, before it's done. Nothing if it changes nothing."""
    person = await _by_handle(db, handle)
    if await is_keeper(db, space.id, person.id) != on:
        did = (
            "put {person} in charge of a space" if on else "took {person} off looking after a space"
        )
        teamlog.note(db, by, did, person=person.id, place=space.title)


async def add_keeper(db: AsyncSession, staff_id: uuid.UUID, slug: str, handle: str) -> None:
    """Put someone in charge of a space. They join it if they are not in it yet."""
    space = await get_by_slug(db, slug)
    person = await _by_handle(db, handle)
    if await is_keeper(db, space.id, person.id):
        return
    db.add(SpaceKeeper(space_id=space.id, user_id=person.id, added_by=staff_id))
    if not await is_member(db, space.id, person.id):
        db.add(SpaceMember(space_id=space.id, user_id=person.id))
        await gathering.joined(db, space)
    await db.commit()


async def could_keep(
    db: AsyncSession, me: uuid.UUID, slug: str, q: str, staff: bool = False
) -> list[PersonOut]:
    """While typing a name or handle: people in the space who don't look after it yet, the closest first.
    Only for those who look after it."""
    space = await _editable(db, me, slug, staff)
    t = q.strip().lstrip("@")
    if not t:
        return []
    ids = list(
        await db.scalars(
            select(User.id)
            .join(SpaceMember, SpaceMember.user_id == User.id)
            .where(
                SpaceMember.space_id == space.id,
                User.status == "active",
                ~exists().where(SpaceKeeper.space_id == space.id, SpaceKeeper.user_id == User.id),
                ~kept_apart(me, User.id),
                matches(t, User.display_name, User.handle),
            )
            .order_by(closeness(t, User.display_name, User.handle).desc(), User.display_name)
            .limit(6)
        )
    )
    people = await people_by_id(db, set(ids))
    return [people[i] for i in ids if i in people]


async def share_keeping(
    db: AsyncSession, user_id: uuid.UUID, slug: str, handle: str, staff: bool = False
) -> None:
    """Someone who looks after a space asks another member to look after it too."""
    space = await _editable(db, user_id, slug, staff)
    person = await _by_handle(db, handle)
    if not await is_member(db, space.id, person.id):
        raise AppError("not_member", "They need to be in the space first.", 409)
    if not await is_keeper(db, space.id, person.id):
        db.add(SpaceKeeper(space_id=space.id, user_id=person.id, added_by=user_id))
        await db.commit()


async def stop_keeping(
    db: AsyncSession, user_id: uuid.UUID, slug: str, handle: str, staff: bool = False
) -> None:
    """A keeper hands it back, or takes someone else off. The one who started it stays unless the team says."""
    space = await _editable(db, user_id, slug, staff)
    person = await _by_handle(db, handle)
    if person.id == space.created_by and not staff and person.id != user_id:
        raise AppError("starter_keeper", "The person who started this space looks after it.", 409)
    await db.execute(
        delete(SpaceKeeper).where(
            SpaceKeeper.space_id == space.id, SpaceKeeper.user_id == person.id
        )
    )
    await db.commit()


async def remove_keeper(db: AsyncSession, slug: str, handle: str) -> None:
    """They stop looking after it, and stay in it as anyone else."""
    space = await get_by_slug(db, slug)
    person = await _by_handle(db, handle)
    await db.execute(
        delete(SpaceKeeper).where(
            SpaceKeeper.space_id == space.id, SpaceKeeper.user_id == person.id
        )
    )
    await db.commit()
