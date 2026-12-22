"""Saving someone's journal, handing it back, and forgetting it."""

import json
import logging
import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import audio
from app.errors import AppError, not_found
from app.modules.journal.locking import mine
from app.modules.journal.models import JournalEntry, JournalItem
from app.modules.journal.schemas import EntriesOut, EntryIn, EntryOut, SavedOut
from app.modules.media.storage import get_storage
from app.security import box

log = logging.getLogger(__name__)

ROW_MAX = 256 * 1024
RECORDING_MAX = 10 * 1024 * 1024
TOTAL_MAX = 500 * 1024 * 1024
COUNT_MAX = 50_000
PAGE = 500
PURPOSE = "journal"


def _about(user_id: uuid.UUID, entry_id: str) -> str:
    return f"{user_id}:{entry_id}"


async def save(
    db: AsyncSession,
    user_id: uuid.UUID,
    entries: list[EntryIn],
    *,
    keep: bool = False,
    file: tuple[str, int] | None = None,
) -> SavedOut:
    """`file`: where the sound of a single recording is, and its size."""
    wanted = {e.id: e for e in entries}  # said twice: the last one counts
    j = await mine(db, user_id, lock=True)
    old = {
        r.id: r
        for r in await db.scalars(
            select(JournalEntry).where(JournalEntry.user_id == user_id, JournalEntry.id.in_(wanted))
        )
    }
    if keep:
        wanted = {i: e for i, e in wanted.items() if i not in old}
    rows = {
        e.id: json.dumps(e.row, ensure_ascii=False, separators=(",", ":")).encode()
        for e in wanted.values()
        if e.row is not None
    }
    if any(len(b) > ROW_MAX for b in rows.values()):
        raise AppError("too_big", "That's too long to keep in one page.", 413)
    count, size = (
        await db.execute(
            select(func.count(), func.coalesce(func.sum(JournalEntry.size), 0)).where(
                JournalEntry.user_id == user_id, JournalEntry.id.not_in(list(wanted))
            )
        )
    ).one()
    adding = sum(len(b) for b in rows.values()) + (file[1] if file else 0)
    if count + len(rows) > COUNT_MAX or size + adding > TOTAL_MAX:
        raise AppError("journal_full", "Your journal is full.", 413)
    before = j.seq
    stale: list[str] = []
    for e in wanted.values():
        row = old.get(e.id)
        if row is None:
            if e.row is None:
                continue  # never got here, and it's already gone
            row = JournalEntry(user_id=user_id, id=e.id)
            db.add(row)
        j.seq += 1
        row.kind, row.seq = e.kind, j.seq
        if e.row is None:
            row.body, row.size = None, 0
        else:
            row.body = box.seal(PURPOSE, rows[e.id], _about(user_id, e.id))
            row.size = len(rows[e.id]) + (file[1] if file else 0)
        if row.file and (e.row is None or file):
            stale.append(row.file)
            row.file = None
        if file and e.row is not None:
            row.file = file[0]
    after = j.seq
    await db.commit()
    await forget(stale)
    return SavedOut(before=before, seq=after)


async def since(db: AsyncSession, user_id: uuid.UUID, seq: int) -> EntriesOut:
    found = list(
        await db.scalars(
            select(JournalEntry)
            .where(JournalEntry.user_id == user_id, JournalEntry.seq > seq)
            .order_by(JournalEntry.seq)
            .limit(PAGE + 1)
        )
    )
    return EntriesOut(
        entries=[
            EntryOut(id=r.id, kind=r.kind, seq=r.seq, row=_open(user_id, r)) for r in found[:PAGE]
        ],
        more=len(found) > PAGE,
    )


def _open(user_id: uuid.UUID, r: JournalEntry) -> dict[str, Any] | None:
    if r.body is None:
        return None
    row: dict[str, Any] = json.loads(box.unseal(PURPOSE, r.body, _about(user_id, r.id)))
    return row


async def save_recording(
    db: AsyncSession,
    user_id: uuid.UUID,
    entry_id: str,
    data: bytes,
    *,
    secs: int,
    date: int,
    keep: bool,
) -> SavedOut:
    """Made into something every phone plays, then sealed."""
    if len(data) > RECORDING_MAX:
        raise AppError("too_big", "That's too big to keep.", 413)
    # what it is, from its first bytes: older browsers didn't always say
    ctype = next((t for t in audio.AUDIO if audio.sounds_like(data, t)), None)
    if ctype is None:
        raise AppError("bad_audio", "That recording could not be read.", 415)
    if keep and await db.get(JournalEntry, (user_id, entry_id)) is not None:
        j = await mine(db, user_id)
        return SavedOut(before=j.seq, seq=j.seq)
    storage = get_storage()
    if storage is None:
        raise AppError("journal_unavailable", "Recordings can't be kept right now.", 503)
    data, ctype, _ = await audio.playable_everywhere(data, ctype)
    sealed = box.seal(PURPOSE, data, _about(user_id, entry_id))
    key = f"journal/{uuid.uuid4().hex}{uuid.uuid4().hex}.bin"
    await storage.write_public(key, sealed, "application/octet-stream")
    row = {"id": entry_id, "date": date, "secs": secs, "type": ctype}
    try:
        return await save(
            db, user_id, [EntryIn(id=entry_id, kind="voices", row=row)], file=(key, len(sealed))
        )
    except Exception:
        await db.rollback()
        await forget([key])
        raise


async def recording(db: AsyncSession, user_id: uuid.UUID, entry_id: str) -> tuple[bytes, str]:
    r = await db.get(JournalEntry, (user_id, entry_id))
    row = _open(user_id, r) if r is not None and r.file else None
    if r is None or r.file is None or row is None:
        raise not_found("That recording isn't there any more.")
    storage = get_storage()
    if storage is None:
        raise AppError("journal_unavailable", "That can't be played right now.", 503)
    sealed = await storage.read_public(r.file, RECORDING_MAX + 1024)
    return box.unseal(PURPOSE, sealed, _about(user_id, entry_id)), str(row.get("type", "audio/mp4"))


async def files_of(db: AsyncSession, user_id: uuid.UUID) -> list[str]:
    """Everything of theirs in the file storage, an old copy's files too: for when the account goes."""
    now = select(JournalEntry.file).where(
        JournalEntry.user_id == user_id, JournalEntry.file.is_not(None)
    )
    old = select(JournalItem.key).where(
        JournalItem.user_id == user_id, JournalItem.key.is_not(None)
    )
    return [k for k in [*await db.scalars(now), *await db.scalars(old)] if k]


async def forget(keys: list[str]) -> None:
    storage = get_storage()
    if not keys or storage is None:
        return
    try:
        await storage.delete_public(keys)
    except Exception:  # a sealed file left behind is not worth failing what the person asked for
        log.exception("could not delete %d journal files", len(keys))
