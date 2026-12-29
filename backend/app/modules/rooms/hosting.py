"""What hosts do: open a room, change its size, close it."""

import secrets
import uuid
from datetime import timedelta

from sqlalchemy import delete, exists, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, forbidden
from app.modules.accounts.models import User
from app.modules.rooms import door
from app.modules.rooms.common import CODE_LEN, _hosted, _now
from app.modules.rooms.joining import _step_out
from app.modules.rooms.models import (
    Room,
    RoomGoing,
    RoomHost,
    RoomMember,
    RoomPass,
)
from app.modules.rooms.planning import check_time, told_already
from app.modules.rooms.schemas import (
    CAP_MAX,
    CAP_MIN,
    OpenRoomIn,
)
from app.modules.spaces import gathering
from app.modules.spaces import service as spaces

AGAIN = timedelta(seconds=10)


async def _new_code(db: AsyncSession) -> str:
    """Six digits no other room has right now."""
    while True:
        code = f"{secrets.randbelow(10**CODE_LEN):0{CODE_LEN}}"
        if not await db.scalar(select(exists().where(Room.code == code))):
            return code


async def new_code(db: AsyncSession, user_id: uuid.UUID) -> str:
    """The old code and links stop working. Whoever is inside stays."""
    room = await _hosted(db, user_id)
    if room.code is None:
        raise AppError("not_private", "Anyone in the space can come in.", 409)
    room.code = await _new_code(db)
    inside = select(RoomMember.user_id).where(RoomMember.room_id == room.id)
    await db.execute(
        delete(RoomPass).where(RoomPass.room_id == room.id, RoomPass.user_id.not_in(inside))
    )
    await db.commit()
    return room.code


async def make_private(db: AsyncSession, user_id: uuid.UUID) -> str:
    """A code from now on. Whoever is inside, or said they'd come, can still come back."""
    room = await _hosted(db, user_id)
    if room.porch:
        raise AppError("porch", "The porch stays open.", 409)
    if room.code is None:
        room.code = await _new_code(db)
        inside = select(RoomMember.user_id).where(RoomMember.room_id == room.id)
        await door.let(db, room.id, list(await db.scalars(inside)))
        said = select(RoomGoing.room_id, RoomGoing.user_id).where(RoomGoing.room_id == room.id)
        await db.execute(
            insert(RoomPass).from_select(["room_id", "user_id"], said).on_conflict_do_nothing()
        )
        await db.commit()
    return room.code


async def open_room(db: AsyncSession, user_id: uuid.UUID, body: OpenRoomIn) -> uuid.UUID:
    """Open a room in a space you are in. You host it and speak; a room with a start time waits until then."""
    space = await spaces.get_by_slug(db, body.space_id) if body.space_id != "open" else None
    if space is None or space.status != "open" or not await spaces.is_member(db, space.id, user_id):
        raise forbidden("Rooms open inside a space you are in.")
    gathering.check(space)
    now = _now()
    # one at a time, so a second tap or a retry on bad internet finds the room the first one opened
    await db.scalar(select(User.id).where(User.id == user_id).with_for_update())
    later = (
        body.starts_at if body.starts_at and body.starts_at > now + timedelta(minutes=1) else None
    )
    if body.starts_at and not later and body.starts_at < now - timedelta(minutes=5):
        raise AppError("too_soon", "That time has already passed.", 422)
    if later:
        check_time(later, now)
    same = await db.scalar(
        select(Room.id).where(
            Room.created_by == user_id,
            Room.created_at > now - AGAIN,
            Room.closing_at.is_(None),
            Room.space_id == space.id,
            Room.title == body.title,
            Room.topic == body.topic,
            Room.cap == body.cap,
            Room.starts_at.is_not_distinct_from(later),
            Room.weekly_tz.is_not(None) if body.weekly and later else Room.weekly_tz.is_(None),
            Room.host_approves_time == body.host_approves_time,
            Room.knock == body.knock,
            Room.code.is_not(None) if body.private else Room.code.is_(None),
        )
    )
    if same:
        return same
    room = Room(
        space_id=space.id,
        title=body.title,
        topic=body.topic,
        cap=body.cap,
        starts_at=later,
        reminded=told_already(later, now) if later else 0,
        ends_at=(later or now) + timedelta(minutes=body.minutes),
        created_by=user_id,
        host_approves_time=body.host_approves_time,
        knock=body.knock,
        code=await _new_code(db) if body.private else None,
    )
    if body.weekly and later:
        room.weekly_tz = await db.scalar(select(User.timezone).where(User.id == user_id))
        room.weekly_minutes = body.minutes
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


async def set_about(db: AsyncSession, user_id: uuid.UUID, title: str, topic: str) -> None:
    """Its name, and what it's about."""
    room = await _hosted(db, user_id)
    if room.porch:
        raise AppError("porch", "The porch stays as it is.", 409)
    room.title, room.topic = title, topic
    await db.commit()


async def set_knock(db: AsyncSession, user_id: uuid.UUID, on: bool) -> None:
    """Whether people knock, or come straight in. Whoever was waiting goes in when it's turned off."""
    room = await _hosted(db, user_id)
    if room.porch:
        raise AppError("porch", "The porch is open to everyone.", 409)
    room.knock = on
    await db.commit()


async def close(db: AsyncSession, user_id: uuid.UUID) -> None:
    room = await _hosted(db, user_id)
    if room.porch:
        raise AppError("porch", "The porch stays open.", 409)
    if room.closing_at is None:
        room.closing_at = _now()
    await db.commit()
