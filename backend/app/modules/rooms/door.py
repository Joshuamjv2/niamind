"""The door. While a host is in the room, whoever comes knocks, and a host lets them in; with no host there, they
come straight in, so nobody waits for someone who isn't there. Someone let in once can leave and come back.
Someone a host removes can't come back into that room, the next weeks of a weekly one too.

Someone waiting is only shown while their app is still open on the room (it checks in as it looks).

A host can turn knocking off (Room.knock): then whoever can get to the room comes straight in.
"""

import uuid
from datetime import datetime, timedelta

from sqlalchemy import delete, exists, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.modules.rooms.common import _hosted, _is_host, _now
from app.modules.rooms.models import (
    Room,
    RoomGoing,
    RoomHost,
    RoomKnock,
    RoomLine,
    RoomMember,
    RoomPass,
    RoomRemoved,
)

GONE = timedelta(seconds=90)  # not heard from for this long: they stopped waiting
CHECK_IN = timedelta(seconds=20)
NOT_NOW = timedelta(minutes=10)  # after a "not now", before they can knock again


async def let(db: AsyncSession, room_id: uuid.UUID, who: list[uuid.UUID]) -> None:
    """They come straight in from now on."""
    if who:
        q = insert(RoomPass).values([{"room_id": room_id, "user_id": u, "ok": True} for u in who])
        await db.execute(
            q.on_conflict_do_update(index_elements=["room_id", "user_id"], set_={"ok": True})
        )


async def host_here(db: AsyncSession, room_id: uuid.UUID) -> uuid.UUID | None:
    """The host who has been in the room longest, if one is."""
    return await db.scalar(
        select(RoomMember.user_id)
        .join(
            RoomHost,
            (RoomHost.room_id == RoomMember.room_id) & (RoomHost.user_id == RoomMember.user_id),
        )
        .where(RoomMember.room_id == room_id)
        .order_by(RoomMember.joined_at)
        .limit(1)
    )


async def open_to(db: AsyncSession, room: Room, user_id: uuid.UUID) -> bool:
    """Nothing to wait for: the porch, a room without knocking, its hosts, someone already let in, or no host there to ask."""
    if room.porch or not room.knock or await _is_host(db, room.id, user_id):
        return True
    p = await db.get(RoomPass, (room.id, user_id))
    return bool(p and p.ok) or await host_here(db, room.id) is None


def _still_no(k: RoomKnock, now: datetime) -> bool:
    return k.no_at is not None and k.no_at > now - NOT_NOW


async def knock(db: AsyncSession, room: Room, user_id: uuid.UUID) -> None:
    """The caller commits."""
    now = _now()
    k = await db.get(RoomKnock, (room.id, user_id))
    if k is None:
        q = insert(RoomKnock).values(room_id=room.id, user_id=user_id)
        await db.execute(q.on_conflict_do_nothing())  # two quick taps
    elif not _still_no(k, now):
        if k.no_at is not None or k.seen_at < now - GONE:
            k.at = now  # back at the end of the line
        k.seen_at, k.no_at = now, None


async def stop(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> None:
    """A "not now" is remembered, so leaving the door and coming back doesn't get round it."""
    await db.execute(
        delete(RoomKnock).where(
            RoomKnock.room_id == room_id, RoomKnock.user_id == user_id, RoomKnock.no_at.is_(None)
        )
    )
    await db.commit()


async def waiting(db: AsyncSession, room_id: uuid.UUID) -> list[uuid.UUID]:
    """Who's at the door now, first come first."""
    q = select(RoomKnock.user_id).where(
        RoomKnock.room_id == room_id,
        RoomKnock.no_at.is_(None),
        RoomKnock.seen_at > _now() - GONE,
    )
    return list(await db.scalars(q.order_by(RoomKnock.at, RoomKnock.user_id)))


async def still_there(db: AsyncSession, room_id: uuid.UUID, user_id: uuid.UUID) -> str | None:
    """Someone looking at a room they aren't in: "waiting" (and still here), "not_now", or None."""
    k = await db.get(RoomKnock, (room_id, user_id))
    now = _now()
    if k is None:
        return None
    if k.no_at is not None:
        return "not_now" if _still_no(k, now) else None
    if k.seen_at < now - CHECK_IN:
        await db.execute(
            update(RoomKnock)
            .where(RoomKnock.room_id == room_id, RoomKnock.user_id == user_id)
            .values(seen_at=now)
        )
        await db.commit()
    return "waiting"


async def answer(
    db: AsyncSession, host_id: uuid.UUID, who: uuid.UUID | None, yes: bool
) -> list[uuid.UUID]:
    """Hosts only: let one person in, or everyone waiting (`who` None), or not now. Answers with who it was."""
    room = await _hosted(db, host_id)
    at_door = await waiting(db, room.id)
    if who is not None:
        at_door = [u for u in at_door if u == who]
    mine = (RoomKnock.room_id == room.id, RoomKnock.user_id.in_(at_door))
    if yes:
        await let(db, room.id, at_door)
        await db.execute(delete(RoomKnock).where(*mine))
    else:
        await db.execute(update(RoomKnock).where(*mine).values(no_at=_now()))
    await db.commit()
    return at_door


async def was_removed(db: AsyncSession, room_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    return await db.get(RoomRemoved, (room_id, user_id)) is not None


async def remove(db: AsyncSession, host_id: uuid.UUID, who: uuid.UUID) -> None:
    """Hosts only: they leave straight away and can't come back into this room. It can't be undone."""
    room = await _hosted(db, host_id)
    if room.porch:
        raise AppError("porch", "The porch is open to everyone.", 409)
    if await _is_host(db, room.id, who):
        raise AppError("is_host", "A host can't be removed.", 409)
    here = exists().where(RoomMember.room_id == room.id, RoomMember.user_id == who)
    was = exists().where(RoomPass.room_id == room.id, RoomPass.user_id == who, RoomPass.ok)
    if not await db.scalar(select(here | was)):
        raise not_found("They are not in this room.")
    new = insert(RoomRemoved).values(room_id=room.id, user_id=who)
    await db.execute(new.on_conflict_do_nothing())
    for t in (RoomMember, RoomPass, RoomKnock, RoomGoing, RoomLine):
        await db.execute(delete(t).where(t.room_id == room.id, t.user_id == who))
    if room.time_asked_by == who:
        room.time_asked_by = room.time_asked_minutes = None
    await db.commit()
