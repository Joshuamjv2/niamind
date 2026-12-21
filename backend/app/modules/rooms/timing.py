"""Keeping a room open longer: asking for more time, and the host's yes or no."""

import uuid
from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.modules.rooms.common import (
    ROOM_AHEAD,
    _can_add_time,
    _closing_since,
    _current,
    _hosted,
    _is_host,
    _now,
)


async def more_time(db: AsyncSession, user_id: uuid.UUID, minutes: int) -> tuple[datetime, bool]:
    """Anyone inside can add time in a room's last minutes; never past two hours from now. Where the host
    chose to approve added time, anyone who isn't a host only asks: (ends_at, True) and nothing moves yet."""
    room, _ = await _current(db, user_id)
    now = _now()
    if room.porch or room.ends_at is None:
        raise AppError("porch", "The porch stays open.", 409)
    if not _can_add_time(room, now):
        raise AppError("not_yet", "You can add time in the last 10 minutes of a room.", 409)
    if room.host_approves_time and not await _is_host(db, room.id, user_id):
        room.time_asked_minutes = minutes
        room.time_asked_by = user_id
        await db.commit()
        return room.ends_at, True
    room.ends_at = min(room.ends_at + timedelta(minutes=minutes), now + ROOM_AHEAD)
    room.time_asked_minutes = room.time_asked_by = None
    await db.commit()
    return room.ends_at, False


async def answer_time(db: AsyncSession, user_id: uuid.UUID, yes: bool) -> datetime:
    """Hosts only: say yes to the time someone asked for (never past two hours from now), or no."""
    room = await _hosted(db, user_id)
    if room.ends_at is None or not room.time_asked_minutes:
        raise AppError("no_ask", "Nobody is asking for more time.", 409)
    now = _now()
    if yes:
        if _closing_since(room, now) is not None:
            raise AppError("closing", "This room is closing.", 409)
        room.ends_at = min(
            room.ends_at + timedelta(minutes=room.time_asked_minutes), now + ROOM_AHEAD
        )
    room.time_asked_minutes = room.time_asked_by = None
    await db.commit()
    return room.ends_at
