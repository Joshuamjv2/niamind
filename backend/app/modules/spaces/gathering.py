"""A new space opens for posts and rooms once enough people are in it: a number the team picks (Team > New spaces).

Each space keeps the number it was approved with; changing it is for the ones approved after that. Until then
it can be found, read about and joined, like any other. Once it has opened it stays open, whoever leaves. The Niamind team's own spaces don't wait.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.modules.limits import service as limits
from app.modules.push import service as push
from app.modules.spaces.models import Space, SpaceMember
from app.modules.updates import service as updates


async def _people(db: AsyncSession, space_id: uuid.UUID) -> int:
    await db.flush()
    return await db.scalar(select(func.count()).where(SpaceMember.space_id == space_id)) or 0


async def needs(db: AsyncSession, spaces: list[Space]) -> dict[uuid.UUID, int]:
    """For the ones still waiting: how many more people until each opens."""
    ids = [s.id for s in spaces if s.gathering]
    if not ids:
        return {}
    rows = await db.execute(
        select(SpaceMember.space_id, func.count())
        .where(SpaceMember.space_id.in_(ids))
        .group_by(SpaceMember.space_id)
    )
    there = {row[0]: int(row[1]) for row in rows}
    return {s.id: max(1, (s.opens_with or 1) - there.get(s.id, 0)) for s in spaces if s.gathering}


async def starts(db: AsyncSession, space: Space) -> None:
    """It has just been let up: does it have enough people already? The caller commits."""
    space.opens_with = await limits.get(db, "space_people")
    space.gathering = await _people(db, space.id) < space.opens_with


async def joined(db: AsyncSession, space: Space, who: uuid.UUID | None = None) -> None:
    """Someone came in. If that's enough, it opens and everyone in it hears; on their phones too, except `who`
    just joined and is looking at it. The caller commits."""
    if not space.gathering:
        return
    # two people joining at once are counted one after the other
    await db.refresh(space, with_for_update=True)
    if space.gathering and await _people(db, space.id) >= (space.opens_with or 1):
        await _opens(db, space, who)


async def _opens(db: AsyncSession, space: Space, but: uuid.UUID | None) -> None:
    space.gathering = False
    for person in list(
        await db.scalars(select(SpaceMember.user_id).where(SpaceMember.space_id == space.id))
    ):
        updates.tell(db, person, "space_opened", space=space.slug, title=space.title)
        if person != but:
            push.later(db, person, "space_opened", space.id, space.title, datetime.now(UTC))


def check(space: Space) -> None:
    if space.gathering:
        raise AppError("gathering", "This space opens when a few more people join.", 409)
