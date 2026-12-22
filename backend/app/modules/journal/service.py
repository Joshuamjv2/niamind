"""Keeping, handing back and forgetting the locked copy of a journal. Nothing here can look inside it."""

import base64
import logging
import uuid
from datetime import UTC, datetime

from redis.asyncio import Redis
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, conflict, not_found
from app.modules.accounts import service as accounts
from app.modules.accounts.models import User
from app.modules.journal.models import JournalCopy, JournalItem
from app.modules.journal.schemas import (
    CopyOut,
    ItemOut,
    ItemsOut,
    LockIn,
    SavedOut,
    SpareIn,
    SpareLock,
)
from app.modules.media.storage import get_storage

log = logging.getLogger(__name__)

SMALL = 64 * 1024  # up to this sits in the database
ITEM_MAX = 10 * 1024 * 1024
TOTAL_MAX = 500 * 1024 * 1024
COUNT_MAX = 50_000
PAGE = 200


async def _copy(
    db: AsyncSession, user_id: uuid.UUID, copy_id: uuid.UUID, *, lock: bool = False
) -> JournalCopy:
    """The person's copy, if it's still the one this device knows. `lock`: one writer at a time, so `seq` never
    skips past something another device hasn't finished saving."""
    q = select(JournalCopy).where(JournalCopy.user_id == user_id)
    c = await db.scalar(q.with_for_update() if lock else q)
    if c is None or c.id != copy_id:
        raise not_found("That copy of your journal isn't here any more.")
    return c


async def find(db: AsyncSession, user_id: uuid.UUID) -> CopyOut | None:
    c = await db.scalar(select(JournalCopy).where(JournalCopy.user_id == user_id))
    if c is None:
        return None
    items = await db.scalar(
        select(func.count()).where(JournalItem.user_id == user_id, JournalItem.gone.is_(False))
    )
    return CopyOut(
        id=c.id,
        salt=c.salt,
        rounds=c.rounds,
        wrapped=c.wrapped,
        sealed_code=c.sealed_code,
        spare=SpareLock(salt=c.spare_salt, rounds=c.spare_rounds, wrapped=c.spare_wrapped)
        if c.spare_salt and c.spare_rounds and c.spare_wrapped
        else None,
        seq=c.seq,
        items=items or 0,
        updated_at=c.updated_at,
    )


async def start(db: AsyncSession, user_id: uuid.UUID, body: LockIn) -> CopyOut:
    made = await db.scalar(
        insert(JournalCopy)
        .values(user_id=user_id, id=uuid.uuid4(), seq=0, **body.model_dump())
        .on_conflict_do_nothing()
        .returning(JournalCopy.id)
    )
    if made is None:
        raise conflict("copy_exists", "Your account already keeps a copy of your journal.")
    await db.commit()
    out = await find(db, user_id)
    assert out is not None
    return out


async def change_code(
    db: AsyncSession, user_id: uuid.UUID, copy_id: uuid.UUID, body: LockIn
) -> None:
    c = await _copy(db, user_id, copy_id, lock=True)
    c.salt, c.rounds, c.wrapped, c.sealed_code = (
        body.salt,
        body.rounds,
        body.wrapped,
        body.sealed_code,
    )
    await db.commit()


async def keep_spare(
    db: AsyncSession, user: User, copy_id: uuid.UUID, body: SpareIn, redis: Redis
) -> None:
    """Let their password open the copy too. The password is checked, then forgotten."""
    await accounts.check_password(user, body.password, redis)
    c = await _copy(db, user.id, copy_id, lock=True)
    c.spare_salt, c.spare_rounds, c.spare_wrapped = body.salt, body.rounds, body.wrapped
    await db.commit()


async def save(
    db: AsyncSession,
    user_id: uuid.UUID,
    copy_id: uuid.UUID,
    items: list[tuple[str, bytes | None]],
) -> SavedOut:
    if any(d is not None and len(d) > ITEM_MAX for _, d in items):
        raise AppError("too_big", "That's too big to keep.", 413)
    # files first, each under a new name, so nothing already saved is touched until the rows are in
    keys: dict[str, str] = {}
    storage = get_storage()
    for item_id, data in items:
        if data is None or len(data) <= SMALL:
            continue
        if storage is None:
            raise AppError("journal_unavailable", "That can't be kept right now.", 503)
        key = f"journal/{uuid.uuid4().hex}{uuid.uuid4().hex}.bin"
        await storage.write_public(key, data, "application/octet-stream")
        keys[item_id] = key
    try:
        c = await _copy(db, user_id, copy_id, lock=True)
        ids = [i for i, _ in items]
        count, size = (
            await db.execute(
                select(func.count(), func.coalesce(func.sum(JournalItem.size), 0)).where(
                    JournalItem.user_id == user_id, JournalItem.id.not_in(ids)
                )
            )
        ).one()
        if (
            count + len(ids) > COUNT_MAX
            or size + sum(len(d) for _, d in items if d is not None) > TOTAL_MAX
        ):
            raise AppError("journal_full", "There's no room left for the copy.", 413)
        old = {
            r.id: r
            for r in await db.scalars(
                select(JournalItem).where(JournalItem.user_id == user_id, JournalItem.id.in_(ids))
            )
        }
        stale = [r.key for r in old.values() if r.key]
        before, seqs = c.seq, {}
        for item_id, data in items:
            c.seq += 1
            row = old.get(item_id)
            if row is None:
                row = old[item_id] = JournalItem(user_id=user_id, id=item_id)
                db.add(row)
            row.seq = seqs[item_id] = c.seq
            row.gone = data is None
            row.size = len(data) if data is not None else 0
            row.key = keys.get(item_id)
            row.data = data if data is not None and row.key is None else None
        c.updated_at = datetime.now(UTC)
        after = c.seq
        await db.commit()
    except Exception:
        await db.rollback()
        await forget(list(keys.values()))
        raise
    await forget(stale)
    return SavedOut(before=before, seq=after, seqs=seqs)


async def changed_since(
    db: AsyncSession, user_id: uuid.UUID, copy_id: uuid.UUID, since: int
) -> ItemsOut:
    await _copy(db, user_id, copy_id)
    rows = list(
        await db.scalars(
            select(JournalItem)
            .where(JournalItem.user_id == user_id, JournalItem.seq > since)
            .order_by(JournalItem.seq)
            .limit(PAGE + 1)
        )
    )
    return ItemsOut(
        items=[
            ItemOut(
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
        raise not_found("That isn't in your journal any more.")
    if row.data is not None:
        return row.data
    storage = get_storage()
    if storage is None or row.key is None:
        raise AppError("journal_unavailable", "That can't be opened right now.", 503)
    return await storage.read_public(row.key, ITEM_MAX)


async def stop(db: AsyncSession, user_id: uuid.UUID, copy_id: uuid.UUID) -> None:
    """Forget the copy, files and all. Devices that have the journal keep theirs."""
    await _copy(db, user_id, copy_id, lock=True)
    keys = await files_of(db, user_id)
    await db.execute(delete(JournalCopy).where(JournalCopy.user_id == user_id))
    await db.commit()
    await forget(keys)


async def files_of(db: AsyncSession, user_id: uuid.UUID) -> list[str]:
    return [
        k
        for k in await db.scalars(
            select(JournalItem.key).where(
                JournalItem.user_id == user_id, JournalItem.key.is_not(None)
            )
        )
        if k
    ]


async def forget(keys: list[str]) -> None:
    storage = get_storage()
    if not keys or storage is None:
        return
    try:
        await storage.delete_public(keys)
    except Exception:  # a locked file left behind is not worth failing what the person asked for
        log.exception("could not delete %d journal files", len(keys))
