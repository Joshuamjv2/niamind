"""Talking in a room: messages and voice notes, pins, and shared notes."""

import uuid

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app import audio
from app.errors import AppError, not_found
from app.ids import uuid7
from app.modules.emojis.models import Emoji
from app.modules.emojis.words import TOKEN, is_usual
from app.modules.media.storage import get_storage
from app.modules.rooms.common import _closing_since, _current, _hosted, _now
from app.modules.rooms.models import (
    Room,
    RoomMessage,
    RoomNote,
    RoomReaction,
)
from app.modules.rooms.schemas import (
    MessageIn,
)


async def _writable(db: AsyncSession, user_id: uuid.UUID) -> Room:
    room, m = await _current(db, user_id)
    if _closing_since(room, _now()) is not None:
        raise AppError("closing", "This room is closing.", 409)
    if not m.speaking:
        raise AppError("listening", "Join the conversation to write here.", 409)
    return room


async def send(db: AsyncSession, user_id: uuid.UUID, body: MessageIn) -> uuid.UUID:
    room = await _writable(db, user_id)
    msg = RoomMessage(
        room_id=room.id,
        author_id=user_id,
        text=body.text,
        voice=body.voice.model_dump() if body.voice else None,
    )
    db.add(msg)
    await db.commit()
    return msg.id


async def _message(db: AsyncSession, room_id: uuid.UUID, msg_id: uuid.UUID) -> RoomMessage:
    msg = await db.get(RoomMessage, msg_id)
    if msg is None or msg.room_id != room_id:
        raise not_found("That message is not there any more.")
    return msg


MOST_EACH = 3  # different emojis one person can put on one message
MOST_KINDS = 12  # different emojis on one message


async def react(
    db: AsyncSession, user_id: uuid.UUID, msg_id: uuid.UUID, emoji: str, on: bool
) -> None:
    """Put an emoji on a message, or take yours off. For people in the conversation, like writing."""
    room = await _writable(db, user_id)
    msg = await _message(db, room.id, msg_id)
    mine = (RoomReaction.message_id == msg.id, RoomReaction.user_id == user_id)
    if not on:
        await db.execute(delete(RoomReaction).where(*mine, RoomReaction.emoji == emoji))
        await db.commit()
        return
    made = TOKEN.fullmatch(emoji)
    if made:
        e = await db.scalar(select(Emoji).where(Emoji.code == made[2]))
        if e is None:
            raise not_found("That emoji isn’t there any more.")
        emoji = f":{e.name}~{e.code}:"  # one spelling, whatever people call it themselves
    elif not is_usual(emoji):
        raise AppError("not_an_emoji", "That isn’t an emoji.", 422)
    # one at a time on a message, so the limits hold
    await db.scalar(select(RoomMessage.id).where(RoomMessage.id == msg.id).with_for_update())
    each = await db.scalar(select(func.count()).select_from(RoomReaction).where(*mine))
    kinds = set(
        await db.scalars(select(RoomReaction.emoji).where(RoomReaction.message_id == msg.id))
    )
    if (each or 0) >= MOST_EACH or (emoji not in kinds and len(kinds) >= MOST_KINDS):
        raise AppError("enough", "That’s plenty of emojis on this one.", 409)
    row = insert(RoomReaction).values(message_id=msg.id, user_id=user_id, emoji=emoji)
    await db.execute(row.on_conflict_do_nothing())
    await db.commit()


async def suggest_pin(db: AsyncSession, user_id: uuid.UUID, msg_id: uuid.UUID) -> None:
    """Anyone in the room can ask; hosts decide."""
    room, _ = await _current(db, user_id)
    msg = await _message(db, room.id, msg_id)
    if not msg.pinned:
        msg.suggested = True
    await db.commit()


async def set_pinned(db: AsyncSession, user_id: uuid.UUID, msg_id: uuid.UUID, pinned: bool) -> None:
    room = await _hosted(db, user_id)
    msg = await _message(db, room.id, msg_id)
    msg.pinned = pinned
    msg.suggested = False
    await db.commit()


async def dismiss_pin(db: AsyncSession, user_id: uuid.UUID, msg_id: uuid.UUID) -> None:
    room = await _hosted(db, user_id)
    (await _message(db, room.id, msg_id)).suggested = False
    await db.commit()


async def share_note(db: AsyncSession, user_id: uuid.UUID, text: str) -> None:
    room, _ = await _current(db, user_id)
    db.add(RoomNote(room_id=room.id, author_id=user_id, text=text))
    await db.commit()


# A voice note in a room: the sound itself, posted as a message. It lives as long as the room's chat does.
async def send_voice(
    db: AsyncSession, user_id: uuid.UUID, data: bytes, content_type: str, secs: int
) -> uuid.UUID:
    room = await _writable(db, user_id)
    ctype = audio.clean_type(content_type)
    if ctype is None or not audio.sounds_like(data, ctype):
        raise AppError("bad_audio", "That recording could not be read.", 415)
    storage = get_storage()
    if storage is None:
        raise AppError("voice_unavailable", "Voice notes are not available right now.", 503)
    data, ctype, ext = await audio.playable_everywhere(data, ctype)
    name = uuid7().hex
    key = f"rooms/{room.id.hex}/{name}.{ext}"
    await storage.write_public(key, data, ctype)
    msg = RoomMessage(
        room_id=room.id, author_id=user_id, voice={"ref": f"media:{name}", "secs": secs, "key": key}
    )
    db.add(msg)
    await db.commit()
    return msg.id
