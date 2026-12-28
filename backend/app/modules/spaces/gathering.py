"""A new space opens for posts and rooms once enough people are in it: a number the team picks (Team > New spaces).

Until then it can be found, read about and joined, like any other. Once it has opened it stays open, whoever
leaves and whatever the number becomes. The Niamind team's own spaces don't wait.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.modules.limits import service as limits
from app.modules.spaces.models import Space, SpaceMember
from app.modules.updates import service as updates


async def _people(db: AsyncSession, space_id: uuid.UUID) -> int:
    await db.flush()
    return await db.scalar(select(func.count()).where(SpaceMember.space_id == space_id)) or 0


async def starts(db: AsyncSession, space: Space) -> None:
    """It has just been let up: does it have enough people already? The caller commits."""
    space.gathering = await _people(db, space.id) < await limits.get(db, "space_people")


async def joined(db: AsyncSession, space: Space) -> None:
    """Someone came in. If that's enough, it opens and everyone in it hears. The caller commits."""
    if not space.gathering:
        return
    # two people joining at once are counted one after the other
    await db.refresh(space, with_for_update=True)
    if space.gathering and await _people(db, space.id) >= await limits.get(db, "space_people"):
        await _opens(db, space)


async def _opens(db: AsyncSession, space: Space) -> None:
    space.gathering = False
    for person in list(
        await db.scalars(select(SpaceMember.user_id).where(SpaceMember.space_id == space.id))
    ):
        updates.tell(db, person, "space_opened", space=space.slug, title=space.title)


async def settle(db: AsyncSession) -> None:
    """The number changed: the ones that have enough people now open."""
    for space in list(
        await db.scalars(select(Space).where(Space.gathering, Space.status == "open"))
    ):
        await joined(db, space)
    await db.commit()


def check(space: Space) -> None:
    if space.gathering:
        raise AppError("gathering", "This space opens when a few more people join.", 409)
