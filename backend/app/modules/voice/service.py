"""Voice notes for posts: upload the recording, get a reference back, put the reference in the post."""

import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app import audio
from app.errors import AppError
from app.ids import uuid7
from app.modules.media.storage import get_storage
from app.modules.voice.models import VoiceNote

log = logging.getLogger(__name__)
UNUSED_FOR = timedelta(days=1)


async def save(
    db: AsyncSession, owner: uuid.UUID, data: bytes, content_type: str, secs: int
) -> VoiceNote:
    ctype = audio.clean_type(content_type)
    if ctype is None or not audio.sounds_like(data, ctype):
        raise AppError("bad_audio", "That recording could not be read.", 415)
    storage = get_storage()
    if storage is None:
        raise AppError("voice_unavailable", "Voice notes are not available right now.", 503)
    data, ctype, ext = await audio.playable_everywhere(data, ctype)
    note = VoiceNote(id=uuid7(), owner_id=owner, secs=secs, key="")
    note.key = f"voice/{owner.hex}/{note.id.hex}.{ext}"
    await storage.write_public(note.key, data, ctype)
    db.add(note)
    await db.commit()
    return note


def url(key: str) -> str | None:
    storage = get_storage()
    return storage.public_url(key) if storage is not None and key else None


async def claim(db: AsyncSession, owner: uuid.UUID, ref: str) -> dict[str, Any]:
    """The stored form of a post's voice note: yours, uploaded, not used by another post."""
    try:
        note_id = uuid.UUID(hex=ref.removeprefix("media:"))
    except ValueError:
        raise AppError(
            "voice_missing", "That recording isn't uploaded yet. Try again.", 422
        ) from None
    note = await db.get(VoiceNote, note_id)
    if note is None or note.owner_id != owner or note.used_at is not None:
        raise AppError("voice_missing", "That recording isn't uploaded yet. Try again.", 422)
    note.used_at = datetime.now(UTC)
    return {"ref": f"media:{note.id.hex}", "secs": note.secs, "key": note.key}


async def forget(keys: list[str]) -> None:
    storage = get_storage()
    if not keys or storage is None:
        return
    try:
        await storage.delete_public(keys)
    except Exception:  # a file left behind is not worth failing what the person asked for
        log.exception("could not delete %d voice notes", len(keys))


async def drop_for_post(db: AsyncSession, voice: dict[str, Any] | None) -> None:
    key = (voice or {}).get("key")
    if not key:
        return
    await db.execute(delete(VoiceNote).where(VoiceNote.key == key))
    await forget([key])


async def sweep(db: AsyncSession) -> int:
    """Recordings uploaded but never posted (the post was abandoned) go after a day."""
    stale = list(
        (
            await db.execute(
                delete(VoiceNote)
                .where(
                    VoiceNote.used_at.is_(None),
                    VoiceNote.created_at < datetime.now(UTC) - UNUSED_FOR,
                )
                .returning(VoiceNote.key)
            )
        ).scalars()
    )
    await db.commit()
    await forget(stale)
    return len(stale)
