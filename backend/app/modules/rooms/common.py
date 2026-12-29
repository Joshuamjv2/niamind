"""What every part of rooms shares: the clock, when a room closes, and finding a room or someone's place in one."""

import logging
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, and_, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.errors import AppError, not_found
from app.modules.rooms.models import (
    Room,
    RoomHost,
    RoomMember,
    RoomPass,
    RoomRemoved,
)
from app.modules.safety.rules import kept_apart
from app.modules.spaces import service as spaces

log = logging.getLogger(__name__)


FACES = 6


CODE_LEN = 6  # digits in a private room's code


CHAT_SHOWN = 200


def _now() -> datetime:
    return datetime.now(UTC)


def _started(r: Room, now: datetime) -> bool:
    return r.starts_at is None or r.starts_at <= now


# A room runs as long as it was opened for. In its last minutes, anyone inside can add time, as often as
# they like, but never more than ROOM_AHEAD from now: rooms stay open because people chose to keep them.
ADD_TIME_WINDOW = timedelta(minutes=10)


ROOM_AHEAD = timedelta(hours=2)


def _closing_since(r: Room, now: datetime) -> datetime | None:
    """When the room started closing: someone closed it, or its time ran out. Either way everyone inside gets the
    same heads-up (a short countdown) before it's gone, whenever the cleanup happens to run."""
    if r.closing_at is not None:
        return r.closing_at
    if not r.porch and r.ends_at is not None and r.ends_at <= now:
        return r.ends_at
    return None


def _closes_at(r: Room, now: datetime) -> datetime | None:
    since = _closing_since(r, now)
    return since + timedelta(seconds=get_settings().room_close_grace_seconds) if since else None


def _can_add_time(r: Room, now: datetime) -> bool:
    return (
        not r.porch
        and _closing_since(r, now) is None
        and r.ends_at is not None
        and _started(r, now)
        and r.ends_at - now <= ADD_TIME_WINDOW
    )


async def _reachable(db: AsyncSession, user_id: uuid.UUID) -> ColumnElement[bool]:
    """Rooms in your open spaces, and the porch. Never a room hosted by someone kept apart from you, or
    one a host removed you from."""
    space_ids = await spaces.member_ids_open(db, user_id)
    # and private ones you were given the code of, wherever they are
    let_in = and_(
        Room.code.is_not(None),
        exists().where(RoomPass.room_id == Room.id, RoomPass.user_id == user_id),
    )
    removed = exists().where(RoomRemoved.room_id == Room.id, RoomRemoved.user_id == user_id)
    where = or_(Room.porch, let_in, Room.space_id.in_(space_ids))
    apart_host = exists().where(RoomHost.room_id == Room.id, kept_apart(user_id, RoomHost.user_id))
    return and_(where, ~apart_host, ~removed)


async def _room(
    db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID, *, lock: bool = False
) -> Room:
    q = select(Room).where(Room.id == room_id, await _reachable(db, user_id))
    room = (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()
    if room is None:
        if await db.get(RoomRemoved, (room_id, user_id)) is not None:
            raise AppError("removed", "The host removed you from this room.", 403)
        raise not_found("That room is not there any more.")
    return room


async def _membership(db: AsyncSession, user_id: uuid.UUID) -> RoomMember | None:
    return await db.get(RoomMember, user_id)


async def _let_in(db: AsyncSession, room: Room, user_id: uuid.UUID) -> bool:
    """A private room is for its hosts and whoever gave its code."""
    return (
        room.code is None
        or await db.get(RoomPass, (room.id, user_id)) is not None
        or await _is_host(db, room.id, user_id)
    )


async def _current(db: AsyncSession, user_id: uuid.UUID) -> tuple[Room, RoomMember]:
    m = await _membership(db, user_id)
    room = await db.get(Room, m.room_id) if m else None
    if m is None or room is None:
        raise AppError("not_in_room", "You are not in a room.", 409)
    return room, m


async def _is_host(db: AsyncSession, room_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    q = select(exists().where(RoomHost.room_id == room_id, RoomHost.user_id == user_id))
    return bool(await db.scalar(q))


async def _hosted(db: AsyncSession, user_id: uuid.UUID) -> Room:
    room, _ = await _current(db, user_id)
    if not await _is_host(db, room.id, user_id):
        raise AppError("not_host", "Only a host can do that.", 403)
    return room
