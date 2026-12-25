"""Friends of yours in a space, if they let their friends see it.

Which spaces someone is in can say a lot about them (their faith, their health), so nobody else outside the space is
ever told, and friends only when that person switched it on for that space.

Names and faces only, never a number: at most KNOWN_SHOWN people, and `known_more` says there are others.
Someone kept apart from you (a block either way) is never shown, and neither are accounts not active.
"""

import uuid
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.accounts.models import User, UserStatus
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.circle.models import Friendship
from app.modules.safety.rules import apart_ids
from app.modules.spaces.models import SpaceMember
from app.modules.spaces.schemas import KnownOut

KNOWN_SHOWN = 3


async def _friends_in(
    db: AsyncSession, user_id: uuid.UUID, space_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[PersonOut]]:
    """By name, for each space."""
    if not space_ids:
        return {}
    friends = (
        select(Friendship.user_b)
        .where(Friendship.user_a == user_id)
        .union(select(Friendship.user_a).where(Friendship.user_b == user_id))
    )
    rows = list(
        await db.execute(
            select(SpaceMember.space_id, SpaceMember.user_id)
            .join(User, User.id == SpaceMember.user_id)
            .where(
                SpaceMember.space_id.in_(space_ids),
                SpaceMember.shown,
                SpaceMember.user_id.in_(friends),
                User.status == UserStatus.ACTIVE,
            )
        )
    )
    apart = set(await apart_ids(db, user_id)) if rows else set()
    people = await people_by_id(db, {uid for _, uid in rows if uid not in apart})
    here = defaultdict(list)
    for sid, uid in rows:
        if uid in people:
            here[sid].append(people[uid])
    return {sid: sorted(ps, key=lambda p: p.name.lower()) for sid, ps in here.items()}


async def known_in(
    db: AsyncSession, user_id: uuid.UUID, space_ids: list[uuid.UUID]
) -> dict[uuid.UUID, tuple[list[KnownOut], bool]]:
    return {
        sid: ([KnownOut(person=p) for p in ps[:KNOWN_SHOWN]], len(ps) > KNOWN_SHOWN)
        for sid, ps in (await _friends_in(db, user_id, space_ids)).items()
    }


async def all_known(db: AsyncSession, user_id: uuid.UUID, space_id: uuid.UUID) -> list[PersonOut]:
    """Everyone behind "Sam and others are here", when it's tapped."""
    return (await _friends_in(db, user_id, [space_id])).get(space_id, [])
