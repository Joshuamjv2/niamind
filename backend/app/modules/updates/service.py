import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import ColumnElement, and_, cast, delete, select, update
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.updates.models import Update, UpdatesSeen

KEEP_FOR = timedelta(days=60)
SHOWN = 100


def tell(
    db: AsyncSession,
    user_id: uuid.UUID | None,
    kind: str,
    at: datetime | None = None,
    **data: Any,
) -> None:
    """Add an update for someone. Joins the caller's transaction: it's saved with what it is about.
    With `at` in the future it stays out of sight until then (a letter that hasn't arrived yet)."""
    if user_id is not None:
        db.add(
            Update(
                user_id=user_id,
                kind=kind,
                data={k: v for k, v in data.items() if v is not None},
                **({"created_at": at} if at else {}),
            )
        )


async def forget_letters(db: AsyncSession, letter_ids: list[str]) -> None:
    """Letters that will never arrive take their updates with them."""
    if letter_ids:
        await db.execute(delete(Update).where(Update.data["letter"].astext.in_(letter_ids)))


async def forget_room(db: AsyncSession, room_id: uuid.UUID, starts_at: str | None = None) -> None:
    """What was said about a room (it's soon, it moved) gives way to what's true now. Invites to it stay, with its
    new time, unless it's off (no `starts_at`)."""
    about = Update.data["room"].astext == str(room_id)
    if starts_at:
        await db.execute(delete(Update).where(about, Update.kind != "room_invite"))
        await db.execute(
            update(Update)
            .where(about)
            .values(data=Update.data.concat(cast({"starts_at": starts_at}, JSONB)))
            .execution_options(synchronize_session=False)
        )
    else:
        await db.execute(delete(Update).where(about))


async def forget_sends(db: AsyncSession, send_ids: list[str]) -> None:
    """A deleted post takes "Sam sent you a post" with it."""
    if send_ids:
        await db.execute(delete(Update).where(Update.data["send"].astext.in_(send_ids)))


async def forget_emoji(db: AsyncSession, code: str) -> None:
    """A deleted emoji takes "Sam sent you an emoji" with it."""
    await db.execute(delete(Update).where(Update.data["emoji"].astext == code))


def _shown(user_id: uuid.UUID) -> ColumnElement[bool]:
    now = datetime.now(UTC)
    return and_(
        Update.user_id == user_id, Update.created_at >= now - KEEP_FOR, Update.created_at <= now
    )


async def recent(db: AsyncSession, user_id: uuid.UUID) -> tuple[list[Update], datetime | None]:
    rows = list(
        await db.scalars(
            select(Update).where(_shown(user_id)).order_by(Update.created_at.desc()).limit(SHOWN)
        )
    )
    seen = await db.scalar(select(UpdatesSeen.seen_at).where(UpdatesSeen.user_id == user_id))
    return rows, seen


async def has_new(db: AsyncSession, user_id: uuid.UUID) -> bool:
    seen = await db.scalar(select(UpdatesSeen.seen_at).where(UpdatesSeen.user_id == user_id))
    q = select(Update.id).where(_shown(user_id))
    if seen is not None:
        q = q.where(Update.created_at > seen)
    return await db.scalar(q.limit(1)) is not None


async def mark_seen(db: AsyncSession, user_id: uuid.UUID) -> None:
    stmt = insert(UpdatesSeen).values(user_id=user_id, seen_at=datetime.now(UTC))
    await db.execute(
        stmt.on_conflict_do_update(
            index_elements=["user_id"], set_={"seen_at": stmt.excluded.seen_at}
        )
    )
    await db.commit()


async def sweep(db: AsyncSession) -> int:
    gone = await db.execute(delete(Update).where(Update.created_at < datetime.now(UTC) - KEEP_FOR))
    await db.commit()
    return int(getattr(gone, "rowcount", 0) or 0)
