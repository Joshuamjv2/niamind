"""Rooms planned for later: moving one, calling it off, and telling the people who said they'd come.

Reminders are worked out when they're due, not written down ahead: so a room that moved, someone who changed
their mind, left the space or was blocked, never needs an old reminder found and taken back.
"""

import uuid
from datetime import datetime, timedelta

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import live
from app.errors import AppError
from app.modules.push import service as push
from app.modules.rooms import weekly
from app.modules.rooms.common import _is_host, _now, _reachable, _room, _started
from app.modules.rooms.models import Room, RoomGoing
from app.modules.updates import service as updates

AHEAD = timedelta(days=7)
SOON = timedelta(minutes=10)
TOO_LATE = timedelta(minutes=10)  # by then an empty room is gone again
TOLD_SOON, TOLD_OPEN = 1, 2


def check_time(at: datetime, now: datetime) -> None:
    if at <= now:
        raise AppError("too_soon", "That time has already passed.", 422)
    if at > now + AHEAD:
        raise AppError("too_far", "A room can be planned up to a week ahead.", 422)


def told_already(starts_at: datetime, now: datetime) -> int:
    """Someone who picks a time a few minutes away doesn't need telling that it's soon."""
    return TOLD_SOON if starts_at <= now + SOON else 0


async def _planned(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> Room:
    room = await _room(db, user_id, room_id, lock=True)
    if not await _is_host(db, room.id, user_id):
        raise AppError("not_host", "Only a host can do that.", 403)
    if _started(room, _now()):
        raise AppError("already_open", "This room has already started.", 409)
    return room


async def _coming(db: AsyncSession, room: Room) -> list[uuid.UUID]:
    """Who said they'd come and still can: not someone who left the space, or is kept apart from a host."""
    said = await db.scalars(select(RoomGoing.user_id).where(RoomGoing.room_id == room.id))
    return [
        u
        for u in list(said)
        if await db.scalar(select(Room.id).where(Room.id == room.id, await _reachable(db, u)))
    ]


async def _tell(
    db: AsyncSession, room: Room, kind: push.Kind, now: datetime, but: uuid.UUID | None = None
) -> None:
    """Under the bell, and on the phones that want it. Whatever we said about this room before goes."""
    at = room.starts_at.isoformat() if room.starts_at else None
    await updates.forget_room(db, room.id, None if kind in ("room_off", "room_skip") else at)
    for u in await _coming(db, room):
        if u != but:
            updates.tell(db, u, kind, room=str(room.id), title=room.title, starts_at=at)
            push.later(db, u, kind, room.id, room.title, now)


async def move(
    db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID, starts_at: datetime
) -> None:
    """A new time, as long as before."""
    room = await _planned(db, user_id, room_id)
    now = _now()
    check_time(starts_at, now)
    assert room.starts_at is not None and room.ends_at is not None  # _planned says so
    if starts_at == room.starts_at:
        return
    room.ends_at += starts_at - room.starts_at
    room.starts_at = starts_at
    room.reminded = told_already(starts_at, now)
    await _tell(db, room, "room_moved", now, but=user_id)
    await db.commit()


async def call_off(
    db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID, only_this: bool = False
) -> None:
    """`only_this`: a weekly room skips a week and is back the next."""
    room = await _planned(db, user_id, room_id)
    again = await weekly.before_it_goes(db, [room.id]) if only_this else []
    await drop(db, room, user_id, "room_skip" if again else "room_off")
    await db.flush()
    for a in again:
        await weekly.plan(db, a, skipped=True)
    await db.commit()


async def drop(db: AsyncSession, room: Room, by: uuid.UUID, kind: push.Kind = "room_off") -> None:
    """A planned room that won't happen. The caller commits."""
    await _tell(db, room, kind, _now(), but=by)
    await db.delete(room)


async def remind(db: AsyncSession) -> int:
    """Runs every few seconds: ten minutes before a planned room, and when it opens, once each."""
    now = _now()
    due = (
        select(Room)
        .where(
            Room.closing_at.is_(None),
            or_(
                (Room.reminded < TOLD_SOON) & (Room.starts_at <= now + SOON),
                (Room.reminded < TOLD_OPEN) & (Room.starts_at <= now),
            ),
        )
        .limit(50)
        .with_for_update(skip_locked=True)
    )
    opened = []
    rooms = list(await db.scalars(due))
    for room in rooms:
        assert room.starts_at is not None  # the query says so
        if room.starts_at > now:
            room.reminded = TOLD_SOON
            await _tell(db, room, "room_soon", now)
            continue
        room.reminded = TOLD_OPEN
        opened.append(room.id)
        if now - room.starts_at < TOO_LATE:
            await _tell(db, room, "room_open", now)
    await db.commit()
    if opened:
        await live.room_changed(*opened)
    return len(rooms)
