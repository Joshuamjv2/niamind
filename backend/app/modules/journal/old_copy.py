"""Copies from when a journal was locked with a code before it got here. Nothing here can look inside one: its owner's
device opens it, saves what's inside to their journal, and then this copy is deleted."""

import base64
import uuid

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.modules.journal.models import JournalCopy, JournalItem
from app.modules.journal.schemas import OldCopyOut, OldItemOut, OldItemsOut, SpareLock
from app.modules.journal.service import forget
from app.modules.media.storage import get_storage

ITEM_MAX = 10 * 1024 * 1024
PAGE = 200


async def _copy(db: AsyncSession, user_id: uuid.UUID, copy_id: uuid.UUID) -> JournalCopy:
    c = await db.scalar(select(JournalCopy).where(JournalCopy.user_id == user_id))
    if c is None or c.id != copy_id:
        raise not_found("That copy of your journal isn't here any more.")
    return c


async def find(db: AsyncSession, user_id: uuid.UUID) -> OldCopyOut | None:
    c = await db.scalar(select(JournalCopy).where(JournalCopy.user_id == user_id))
    if c is None:
        return None
    items = await db.scalar(
        select(func.count()).where(JournalItem.user_id == user_id, JournalItem.gone.is_(False))
    )
    return OldCopyOut(
        id=c.id,
        salt=c.salt,
        rounds=c.rounds,
        wrapped=c.wrapped,
        sealed_code=c.sealed_code,
        spare=SpareLock(salt=c.spare_salt, rounds=c.spare_rounds, wrapped=c.spare_wrapped)
        if c.spare_salt and c.spare_rounds and c.spare_wrapped
        else None,
        items=items or 0,
        updated_at=c.updated_at,
    )


async def since(db: AsyncSession, user_id: uuid.UUID, copy_id: uuid.UUID, seq: int) -> OldItemsOut:
    await _copy(db, user_id, copy_id)
    rows = list(
        await db.scalars(
            select(JournalItem)
            .where(JournalItem.user_id == user_id, JournalItem.seq > seq)
            .order_by(JournalItem.seq)
            .limit(PAGE + 1)
        )
    )
    return OldItemsOut(
        items=[
            OldItemOut(
                id=r.id,
                seq=r.seq,
                gone=r.gone,
                data=base64.b64encode(r.data).decode() if r.data is not None else None,
                big=r.key is not None,
            )
            for r in rows[:PAGE]
        ],
        more=len(rows) > PAGE,
    )


async def read(db: AsyncSession, user_id: uuid.UUID, copy_id: uuid.UUID, item_id: str) -> bytes:
    await _copy(db, user_id, copy_id)
    row = await db.get(JournalItem, (user_id, item_id))
    if row is None or row.gone:
        raise not_found("That isn't there any more.")
    if row.data is not None:
        return row.data
    storage = get_storage()
    if storage is None or row.key is None:
        raise AppError("journal_unavailable", "That can't be opened right now.", 503)
    return await storage.read_public(row.key, ITEM_MAX)


async def done(db: AsyncSession, user_id: uuid.UUID, copy_id: uuid.UUID) -> None:
    """Everything in it is in their journal now."""
    await _copy(db, user_id, copy_id)
    keys = [
        k
        for k in await db.scalars(
            select(JournalItem.key).where(
                JournalItem.user_id == user_id, JournalItem.key.is_not(None)
            )
        )
        if k
    ]
    await db.execute(delete(JournalCopy).where(JournalCopy.user_id == user_id))
    await db.commit()
    await forget(keys)
