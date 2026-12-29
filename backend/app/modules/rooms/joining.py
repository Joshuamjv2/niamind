"""Coming and going: joining (one room at a time), leaving, stepping forward to speak, and saying you'll come to one that hasn't started."""

import uuid

from sqlalchemy import delete, exists, false, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.modules.rooms import door
from app.modules.rooms.common import (
    CODE_LEN,
    _closing_since,
    _current,
    _is_host,
    _let_in,
    _membership,
    _now,
    _room,
    _started,
)
from app.modules.rooms.models import (
    Room,
    RoomGoing,
    RoomHost,
    RoomKnock,
    RoomLine,
    RoomMember,
    RoomPass,
)
from app.modules.safety.models import SpaceRemoval
from app.modules.safety.rules import kept_apart


async def _step_out(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Leave whatever room you are in; mark it empty if you were the last one."""
    was = await db.scalar(
        delete(RoomMember).where(RoomMember.user_id == user_id).returning(RoomMember.room_id)
    )
    if was is None:
        return
    left = await db.scalar(select(func.count()).where(RoomMember.room_id == was))
    if not left:
        await db.execute(
            update(Room).where(Room.id == was, Room.porch == false()).values(emptied_at=_now())
        )


async def join(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> bool:
    """True: in. False: a host is there, so they knocked and wait to be let in."""
    room = await _room(
        db, user_id, room_id, lock=True
    )  # the lock keeps two people from taking the last place
    if _closing_since(room, _now()) is not None:
        raise not_found("That room is closing.")
    if not _started(room, _now()):
        raise AppError("not_started", "This room has not started yet.", 409)
    m = await _membership(db, user_id)
    if m is not None and m.room_id == room.id:
        return True
    if not await _let_in(db, room, user_id):
        raise AppError("code_needed", "This room needs a code.", 403)
    host = await _is_host(db, room.id, user_id)
    here = await db.scalar(select(func.count()).where(RoomMember.room_id == room.id)) or 0
    if here >= room.cap and not host:
        raise AppError("full", "This room is full right now.", 409)
    if not await door.open_to(db, room, user_id):
        await door.knock(db, room, user_id)
        await db.commit()
        return False
    await _step_out(db, user_id)
    if not host and not room.porch:
        await door.let(db, room.id, [user_id])  # they can leave and come back
        await db.execute(
            delete(RoomKnock).where(RoomKnock.room_id == room.id, RoomKnock.user_id == user_id)
        )
    db.add(RoomMember(user_id=user_id, room_id=room.id, speaking=host))
    room.emptied_at = None
    room.weekly_missed = -1  # someone came
    await db.execute(
        delete(RoomLine).where(RoomLine.room_id == room.id, RoomLine.user_id == user_id)
    )
    await db.commit()
    return True


async def give_code(db: AsyncSession, user_id: uuid.UUID, code: str) -> uuid.UUID | None:
    """The room this code opens, now theirs to join; None if it opens nothing. Someone kept apart from its host,
    or taken out of its space, is told the same as for a wrong code."""
    room = await db.scalar(select(Room).where(Room.code == code)) if len(code) == CODE_LEN else None
    if room is None or _closing_since(room, _now()) is not None:
        return None
    if await door.was_removed(db, room.id, user_id):
        raise AppError("removed", "The host removed you from this room.", 403)
    apart = exists().where(RoomHost.room_id == room.id, kept_apart(user_id, RoomHost.user_id))
    gone = exists().where(SpaceRemoval.space_id == room.space_id, SpaceRemoval.user_id == user_id)
    if await db.scalar(select(or_(apart, gone))):
        return None
    await db.execute(
        insert(RoomPass).values(room_id=room.id, user_id=user_id).on_conflict_do_nothing()
    )
    await db.commit()
    return room.id


async def leave(db: AsyncSession, user_id: uuid.UUID) -> None:
    await _step_out(db, user_id)
    await db.commit()


async def speak(db: AsyncSession, user_id: uuid.UUID) -> None:
    _, m = await _current(db, user_id)
    m.speaking = True
    await db.commit()


async def toggle_line(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> bool:
    room = await _room(db, user_id, room_id)
    mine = (RoomLine.room_id == room.id, RoomLine.user_id == user_id)
    if await db.scalar(delete(RoomLine).where(*mine).returning(RoomLine.room_id)):
        await db.commit()
        return False
    if _closing_since(room, _now()) is not None:
        raise not_found("That room is closing.")
    if not _started(room, _now()):
        raise AppError("not_started", "This room has not started yet.", 409)
    if not await _let_in(db, room, user_id):
        raise AppError("code_needed", "This room needs a code.", 403)
    new = insert(RoomLine).values(room_id=room.id, user_id=user_id)
    await db.execute(new.on_conflict_do_nothing())  # two quick taps
    await db.commit()
    return True


async def toggle_going(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> bool:
    room = await _room(db, user_id, room_id)
    if _started(room, _now()):
        raise AppError("already_open", "This room has already started.", 409)
    if not await _let_in(db, room, user_id):
        raise AppError("code_needed", "This room needs a code.", 403)
    mine = (RoomGoing.room_id == room.id, RoomGoing.user_id == user_id)
    if await db.scalar(delete(RoomGoing).where(*mine).returning(RoomGoing.room_id)):
        await db.commit()
        return False
    new = insert(RoomGoing).values(room_id=room.id, user_id=user_id)
    await db.execute(new.on_conflict_do_nothing())  # two quick taps
    await db.commit()
    return True
