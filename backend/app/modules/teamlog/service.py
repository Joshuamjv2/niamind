"""What the team did: who, what and when, kept for a year. Never what a post, comment or letter said.

`note` only adds to what the caller is about to save, so the action and the line about it are saved together, or
neither is. Call it before the step that commits.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.accounts.models import User
from app.modules.safety.models import Report
from app.modules.spaces.models import Space, SpaceKeeper
from app.modules.teamlog.models import TeamAction

KEEP_FOR = timedelta(days=365)
PAGE = 50
THINGS = {
    "post": "a post",
    "comment": "a comment",
    "message": "a room message",
    "letter": "a letter",
    "emoji": "an emoji",
}


def note(
    db: AsyncSession,
    by: User | None,
    did: str,
    *,
    person: uuid.UUID | None = None,
    place: str = "",
) -> None:
    """`did` may say {person}: their name as it is when someone reads it. by=None: done on the server itself."""
    db.add(
        TeamAction(
            by_id=by.id if by else None,
            by_name=by.display_name if by else "Someone on the server",
            did=did,
            person_id=person,
            place=place,
        )
    )


def named(text: str) -> str:
    """A name somebody chose, safe to put in `did`."""
    return text.replace("{", "(").replace("}", ")")


async def note_report(
    db: AsyncSession, by: User, kind: str, target: uuid.UUID, did: str, *, thing: bool = True
) -> None:
    """Something done about a report: "removed" + "a post by {person}"."""
    r = await db.scalar(
        select(Report)
        .where(Report.kind == kind, Report.target_id == target)
        .order_by(Report.created_at.desc())
        .limit(1)
    )
    if r is None:
        return  # nothing reported: what follows will say so
    space = await db.get(Space, r.space_id) if r.space_id else None
    what = f"{THINGS[kind]} by {{person}}" if thing and kind in THINGS else "{person}"
    note(db, by, f"{did} {what}", person=r.subject_id, place=space.title if space else "")


async def only_as_team(db: AsyncSession, user: User, space: Space) -> bool:
    """They can do this because they're on the team, not because the space is theirs to look after."""
    if not user.acts_as_staff or space.created_by == user.id:
        return False
    return not await db.scalar(
        select(exists().where(SpaceKeeper.space_id == space.id, SpaceKeeper.user_id == user.id))
    )


async def page(
    db: AsyncSession, before: uuid.UUID | None
) -> tuple[list[tuple[TeamAction, str]], bool]:
    """Newest first, with the name of who each was about. And whether there's more."""
    q = (
        select(TeamAction, User.display_name)
        .outerjoin(User, User.id == TeamAction.person_id)
        .order_by(TeamAction.id.desc())
        .limit(PAGE + 1)
    )
    if before is not None:
        q = q.where(TeamAction.id < before)
    rows = [(a, name or "someone who left") for a, name in (await db.execute(q))]
    return rows[:PAGE], len(rows) > PAGE


async def sweep(db: AsyncSession) -> int:
    gone = await db.execute(delete(TeamAction).where(TeamAction.at < datetime.now(UTC) - KEEP_FOR))
    await db.commit()
    return gone.rowcount or 0  # type: ignore[attr-defined]
