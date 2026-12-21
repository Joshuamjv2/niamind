"""People you know in a space: your friends, then people you're already in another space with.

Names and faces only, never a number: at most KNOWN_SHOWN people, and `known_more` says there are others.
Someone kept apart from you (a block either way) is never shown, and neither are accounts not active.
"""

import uuid
from collections import defaultdict

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.modules.accounts.models import User, UserStatus
from app.modules.accounts.people import people_by_id
from app.modules.circle.models import Friendship
from app.modules.safety.models import Block
from app.modules.spaces.models import Space, SpaceMember
from app.modules.spaces.schemas import KnownOut

KNOWN_SHOWN = 3


async def known_in(
    db: AsyncSession, user_id: uuid.UUID, space_ids: list[uuid.UUID]
) -> dict[uuid.UUID, tuple[list[KnownOut], bool]]:
    if not space_ids:
        return {}
    friends = set(
        await db.scalars(
            select(Friendship.user_b)
            .where(Friendship.user_a == user_id)
            .union(select(Friendship.user_a).where(Friendship.user_b == user_id))
        )
    )
    apart = set(
        await db.scalars(
            select(Block.blocked_id)
            .where(Block.blocker_id == user_id)
            .union(select(Block.blocker_id).where(Block.blocked_id == user_id))
        )
    )
    # the open spaces you're in, and who else is in each: "you know them from there"
    mine = select(SpaceMember.space_id).where(SpaceMember.user_id == user_id)
    other = aliased(SpaceMember)
    shared: dict[uuid.UUID, list[tuple[uuid.UUID, str]]] = defaultdict(list)
    for uid, sid, title in await db.execute(
        select(other.user_id, Space.id, Space.title)
        .join(Space, Space.id == other.space_id)
        .where(other.space_id.in_(mine), other.user_id != user_id, Space.status == "open")
        .order_by(Space.title)
    ):
        shared[uid].append((sid, title))

    rows = list(
        await db.execute(
            select(SpaceMember.space_id, SpaceMember.user_id)
            .join(User, User.id == SpaceMember.user_id)
            .where(
                SpaceMember.space_id.in_(space_ids),
                SpaceMember.user_id != user_id,
                User.status == UserStatus.ACTIVE,
                or_(
                    SpaceMember.user_id.in_(friends or {uuid.UUID(int=0)}),
                    SpaceMember.user_id.in_(shared.keys() or {uuid.UUID(int=0)}),
                ),
            )
        )
    )
    candidates: dict[uuid.UUID, list[tuple[bool, str | None, uuid.UUID]]] = defaultdict(list)
    for sid, uid in rows:
        if uid in apart:
            continue
        if uid in friends:
            candidates[sid].append((True, None, uid))
            continue
        via = next((t for s, t in shared.get(uid, []) if s != sid), None)
        if via is not None:  # you know them from somewhere other than this very space
            candidates[sid].append((False, via, uid))
    people = await people_by_id(db, {uid for c in candidates.values() for _, _, uid in c})
    out: dict[uuid.UUID, tuple[list[KnownOut], bool]] = {}
    for sid, cs in candidates.items():
        cs = [c for c in cs if c[2] in people]
        cs.sort(key=lambda c: (not c[0], people[c[2]].name.lower()))
        out[sid] = (
            [KnownOut(person=people[uid], friend=f, via=via) for f, via, uid in cs[:KNOWN_SHOWN]],
            len(cs) > KNOWN_SHOWN,
        )
    return out
