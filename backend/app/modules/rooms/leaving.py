"""Out of a space means out of its rooms, whether they left it or were taken out. Off Niamind: out of them all."""

import uuid

from sqlalchemy import Select, delete, exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import live
from app.modules.rooms.common import _membership, _now, _started
from app.modules.rooms.joining import _step_out
from app.modules.rooms.models import Room, RoomGoing, RoomHost, RoomKnock, RoomLine, RoomPass
from app.modules.rooms.planning import drop


async def out_of_space(
    db: AsyncSession, user_id: uuid.UUID, space_id: uuid.UUID
) -> list[uuid.UUID]:
    """They leave the space's rooms and host none of them. A room nobody else hosts closes with the usual
    warning, or is called off if it hadn't started. Answers with the rooms this changed. The caller commits."""
    return await _out_of(db, user_id, select(Room.id).where(Room.space_id == space_id))


async def out_of_all(db: AsyncSession, user_id: uuid.UUID) -> list[uuid.UUID]:
    """The same, for every room there is."""
    return await _out_of(db, user_id, select(Room.id))


async def _out_of(
    db: AsyncSession, user_id: uuid.UUID, theirs: Select[uuid.UUID]
) -> list[uuid.UUID]:
    hosted = list(
        await db.scalars(
            select(Room)
            .where(
                Room.id.in_(theirs),
                exists().where(RoomHost.room_id == Room.id, RoomHost.user_id == user_id),
            )
            .with_for_update()
        )
    )
    changed = [r.id for r in hosted]
    m = await _membership(db, user_id)
    if m and await db.scalar(theirs.where(Room.id == m.room_id)):
        changed.append(m.room_id)
        await _step_out(db, user_id)
    for t in (RoomPass, RoomKnock, RoomGoing, RoomLine, RoomHost):
        await db.execute(delete(t).where(t.user_id == user_id, t.room_id.in_(theirs)))
    for room in hosted:
        if await db.scalar(select(exists().where(RoomHost.room_id == room.id))):
            continue
        if not _started(room, _now()):
            await drop(db, room, user_id)
        elif room.closing_at is None:
            room.closing_at = _now()
    return list(dict.fromkeys(changed))


async def tell(user_id: uuid.UUID, slug: str, changed: list[uuid.UUID]) -> None:
    """The live nudges, after the commit: those rooms, the space's list, and their own app."""
    if changed:
        await live.room_changed(*changed, spaces=[slug])
        await live.user_changed(user_id, "room")
