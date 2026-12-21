"""What hosts do: open a room, change its size, close it."""

import uuid
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, forbidden
from app.modules.rooms.common import _hosted, _now
from app.modules.rooms.joining import _step_out
from app.modules.rooms.models import (
    Room,
    RoomGoing,
    RoomHost,
    RoomMember,
)
from app.modules.rooms.schemas import (
    CAP_MAX,
    CAP_MIN,
    OpenRoomIn,
)
from app.modules.spaces import service as spaces


async def open_room(db: AsyncSession, user_id: uuid.UUID, body: OpenRoomIn) -> uuid.UUID:
    """Open a room in a space you are in. You host it and speak; a room with a start time waits until then."""
    space = await spaces.get_by_slug(db, body.space_id) if body.space_id != "open" else None
    if space is None or space.status != "open" or not await spaces.is_member(db, space.id, user_id):
        raise forbidden("Rooms open inside a space you are in.")
    now = _now()
    later = (
        body.starts_at if body.starts_at and body.starts_at > now + timedelta(minutes=1) else None
    )
    if later and later > now + timedelta(days=7):
        raise AppError("too_far", "A room can be planned up to a week ahead.", 422)
    room = Room(
        space_id=space.id,
        title=body.title,
        topic=body.topic,
        cap=body.cap,
        starts_at=later,
        ends_at=(later or now) + timedelta(minutes=body.minutes),
        created_by=user_id,
        host_approves_time=body.host_approves_time,
    )
    db.add(room)
    await db.flush()
    db.add(RoomHost(room_id=room.id, user_id=user_id))
    if later is None:
        await _step_out(db, user_id)
        db.add(RoomMember(user_id=user_id, room_id=room.id, speaking=True))
    else:
        db.add(RoomGoing(room_id=room.id, user_id=user_id))
    await db.commit()
    return room.id


async def set_cap(db: AsyncSession, user_id: uuid.UUID, cap: int) -> int:
    """Never below the people already inside."""
    room = await _hosted(db, user_id)
    here = await db.scalar(select(func.count()).where(RoomMember.room_id == room.id)) or 0
    room.cap = max(CAP_MIN, min(CAP_MAX, max(cap, here)))
    await db.commit()
    return room.cap


async def close(db: AsyncSession, user_id: uuid.UUID) -> None:
    room = await _hosted(db, user_id)
    if room.porch:
        raise AppError("porch", "The porch stays open.", 409)
    if room.closing_at is None:
        room.closing_at = _now()
    await db.commit()
