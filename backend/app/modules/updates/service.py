import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.updates.models import Update, UpdatesSeen

KEEP_FOR = timedelta(days=60)
SHOWN = 100


def tell(db: AsyncSession, user_id: uuid.UUID | None, kind: str, **data: Any) -> None:
    """Add an update for someone. Joins the caller's transaction: it's saved with what it is about."""
    if user_id is not None:
        db.add(
            Update(
                user_id=user_id, kind=kind, data={k: v for k, v in data.items() if v is not None}
            )
        )


async def recent(db: AsyncSession, user_id: uuid.UUID) -> tuple[list[Update], datetime | None]:
    since = datetime.now(UTC) - KEEP_FOR
    rows = list(
        await db.scalars(
            select(Update)
            .where(Update.user_id == user_id, Update.created_at >= since)
            .order_by(Update.created_at.desc())
            .limit(SHOWN)
        )
    )
    seen = await db.scalar(select(UpdatesSeen.seen_at).where(UpdatesSeen.user_id == user_id))
    return rows, seen


async def has_new(db: AsyncSession, user_id: uuid.UUID) -> bool:
    seen = await db.scalar(select(UpdatesSeen.seen_at).where(UpdatesSeen.user_id == user_id))
    q = select(Update.id).where(
        Update.user_id == user_id, Update.created_at >= datetime.now(UTC) - KEEP_FOR
    )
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
