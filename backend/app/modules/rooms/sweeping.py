"""Tidying up on a timer: closing rooms whose time is up and deleting their chat and sounds."""

from datetime import timedelta

from sqlalchemy import delete, exists, false, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app import live
from app.config import get_settings
from app.modules.media.storage import get_storage
from app.modules.rooms import weekly
from app.modules.rooms.common import _now, log
from app.modules.rooms.models import (
    Room,
    RoomMember,
    RoomMessage,
    RoomNote,
)


async def _forget_sounds(keys: list[str]) -> None:
    storage = get_storage()
    if not keys or storage is None:
        return
    try:
        await storage.delete_public(keys)
    except (
        Exception
    ):  # a file left behind is not worth failing the sweep; the next one does not retry it
        log.exception("could not delete %d room voice notes", len(keys))


async def sweep(db: AsyncSession) -> dict[str, int]:
    """Rooms end. People whose app stopped checking in have left; a room that has gone quiet closes
    (with the usual heads-up); closed and empty rooms are deleted; the porch's chat ages out."""
    s = get_settings()
    now = _now()

    # who left without pressing Leave (closed the tab, phone asleep)
    gone = list(
        (
            await db.execute(
                delete(RoomMember)
                .where(RoomMember.seen_at < now - timedelta(minutes=s.room_away_minutes))
                .returning(RoomMember.user_id, RoomMember.room_id)
            )
        ).all()
    )
    left_rooms = {r for _, r in gone}
    if left_rooms:
        still = exists().where(RoomMember.room_id == Room.id)
        await db.execute(
            update(Room)
            .where(Room.id.in_(left_rooms), ~still, Room.emptied_at.is_(None))
            .values(emptied_at=now)
        )

    # a room nobody has spoken in for a while closes, even with people still sitting in it
    last_said = (
        select(func.max(RoomMessage.created_at))
        .where(RoomMessage.room_id == Room.id)
        .scalar_subquery()
    )
    went_quiet = await db.execute(
        update(Room)
        .where(
            Room.porch == false(),
            Room.closing_at.is_(None),
            or_(Room.starts_at.is_(None), Room.starts_at <= now),
            func.coalesce(last_said, Room.starts_at, Room.created_at)
            < now - timedelta(minutes=s.room_quiet_minutes),
        )
        .values(closing_at=now)
        .returning(Room.id)
    )
    quiet_rooms = list(went_quiet.scalars())
    # and every room ends when its time is up (with the same heads-up), unless someone added time
    timed_out = await db.execute(
        update(Room)
        .where(Room.porch == false(), Room.closing_at.is_(None), Room.ends_at <= now)
        .values(
            closing_at=Room.ends_at
        )  # its heads-up began when the time ran out, not when we noticed
        .returning(Room.id)
    )
    quiet_rooms += list(timed_out.scalars())
    await db.flush()

    quiet = now - timedelta(minutes=s.room_empty_minutes)
    nobody = ~exists().where(RoomMember.room_id == Room.id)
    closed = Room.closing_at < now - timedelta(seconds=s.room_close_grace_seconds)
    empty = (
        (Room.porch == false())
        & nobody
        & (func.coalesce(Room.emptied_at, Room.starts_at, Room.created_at) < quiet)
    )
    porch = select(Room.id).where(Room.porch).scalar_subquery()
    old = now - timedelta(hours=s.porch_chat_hours)
    doomed = select(Room.id).where(or_(closed, empty))
    key = func.jsonb_extract_path_text(RoomMessage.voice, "key")
    sounds = await db.scalars(
        select(key).where(
            key.is_not(None),
            or_(
                RoomMessage.room_id.in_(doomed),
                (RoomMessage.room_id == porch)
                & (RoomMessage.pinned == false())
                & (RoomMessage.created_at < old),
            ),
        )
    )
    keys = [k for k in sounds if k]
    again = await weekly.before_it_goes(db, list(await db.scalars(doomed)))
    rooms = await db.execute(delete(Room).where(or_(closed, empty)).returning(Room.id))
    ended = list(rooms.scalars())
    for a in again:
        if a.room["id"] in ended:
            await weekly.plan(db, a)
    chat = await db.execute(
        delete(RoomMessage).where(
            RoomMessage.room_id == porch,
            RoomMessage.pinned == false(),
            RoomMessage.created_at < old,
        )
    )
    notes = await db.execute(
        delete(RoomNote).where(RoomNote.room_id == porch, RoomNote.created_at < old)
    )
    await db.commit()
    await _forget_sounds(keys)
    # live: people's apps catch up at once (who left, which rooms are closing or gone)
    for uid, _ in gone:
        await live.user_changed(uid, "room")
    if gone or quiet_rooms or ended:
        await live.room_changed(*left_rooms, *quiet_rooms, *ended)
    return {
        "left": len(gone),  # people who had gone without pressing Leave
        "went_quiet": len(quiet_rooms),
        "rooms": len(ended),
        "porch_messages": chat.rowcount or 0,  # type: ignore[attr-defined]
        "porch_notes": notes.rowcount or 0,  # type: ignore[attr-defined]
    }
