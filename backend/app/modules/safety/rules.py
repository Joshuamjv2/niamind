"""The two checks every list of other people's things applies. Kept here, apart from the service, so posts,
comments, letters and rooms can use them without importing each other."""

import uuid

from sqlalchemy import ColumnElement, Select, and_, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from app.modules.accounts.models import User, UserStatus
from app.modules.safety.models import Block, Report


def leaving() -> Select[uuid.UUID]:
    """People who asked for their account to be deleted: out of everyone's sight while they can still change
    their mind (see leaving.py)."""
    return select(User.id).where(User.status == UserStatus.PENDING_DELETION)


def kept_apart(
    viewer: uuid.UUID | InstrumentedAttribute[uuid.UUID],
    other: ColumnElement[uuid.UUID] | InstrumentedAttribute[uuid.UUID],
) -> ColumnElement[bool]:
    """A block between the viewer and `other`, either way, or `other` is deleting their account."""
    return or_(
        exists().where(
            or_(
                and_(Block.blocker_id == viewer, Block.blocked_id == other),
                and_(Block.blocker_id == other, Block.blocked_id == viewer),
            )
        ),
        other.in_(leaving()),
    )


def reported_by(
    viewer: uuid.UUID,
    kind: str,
    target: ColumnElement[uuid.UUID] | InstrumentedAttribute[uuid.UUID],
) -> ColumnElement[bool]:
    """The viewer reported it: it's hidden for them straight away."""
    return exists().where(
        Report.reporter_id == viewer, Report.kind == kind, Report.target_id == target
    )


async def apart_ids(db: AsyncSession, viewer: uuid.UUID) -> set[uuid.UUID]:
    """Everyone with a block between them and the viewer, either way, and everyone deleting their account."""
    out = await db.scalars(
        select(Block.blocked_id)
        .where(Block.blocker_id == viewer)
        .union(select(Block.blocker_id).where(Block.blocked_id == viewer), leaving())
    )
    return set(out)
