"""Rooms: small live conversations inside a space, plus the porch that is open to everyone.

Rules, in one place:
- You can see the porch, and rooms in open spaces you are a member of.
- You are in one room at a time. Joining another moves you.
- You come in listening (unseen). Stepping forward to speak makes you a face and lets you write.
- Chat starts from when you came in. Pins and shared notes catch you up.
- Only hosts pin, change the size, or close. Closing warns everyone, then the room and all its chat are deleted.
"""

import logging
import uuid
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import ColumnElement, and_, delete, exists, false, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app import audio, live
from app.config import get_settings
from app.errors import AppError, forbidden, not_found
from app.ids import uuid7
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.media.storage import get_storage
from app.modules.rooms.models import (
    Room,
    RoomGoing,
    RoomHost,
    RoomLine,
    RoomMember,
    RoomMessage,
    RoomNote,
)
from app.modules.rooms.schemas import (
    CAP_MAX,
    CAP_MIN,
    MessageIn,
    MessageOut,
    NoteOut,
    OpenRoomIn,
    RoomOut,
    RoomViewOut,
    RoomVoiceOut,
    TimeAskOut,
)
from app.modules.safety.rules import apart_ids, kept_apart
from app.modules.spaces import service as spaces
from app.modules.spaces.models import Space

log = logging.getLogger(__name__)

FACES = 6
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
    """Rooms in your open spaces, and the porch. Never a room hosted by someone kept apart from you."""
    space_ids = await spaces.member_ids_open(db, user_id)
    where = or_(Room.porch, Room.space_id.in_(space_ids)) if space_ids else Room.porch.is_(True)
    apart_host = exists().where(RoomHost.room_id == Room.id, kept_apart(user_id, RoomHost.user_id))
    return and_(where, ~apart_host)


async def _room(
    db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID, *, lock: bool = False
) -> Room:
    q = select(Room).where(Room.id == room_id, await _reachable(db, user_id))
    room = (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()
    if room is None:
        raise not_found("That room is not there any more.")
    return room


async def _membership(db: AsyncSession, user_id: uuid.UUID) -> RoomMember | None:
    return await db.get(RoomMember, user_id)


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


async def _out(db: AsyncSession, rooms: list[Room], user_id: uuid.UUID) -> list[RoomOut]:
    if not rooms:
        return []
    ids = [r.id for r in rooms]
    now = _now()
    here = dict(
        (
            await db.execute(
                select(RoomMember.room_id, func.count())
                .where(RoomMember.room_id.in_(ids))
                .group_by(RoomMember.room_id)
            )
        ).all()
    )
    hosts: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    for rid, uid in (
        await db.execute(
            select(RoomHost.room_id, RoomHost.user_id).where(RoomHost.room_id.in_(ids))
        )
    ).all():
        hosts[rid].append(uid)
    faces: dict[uuid.UUID, list[uuid.UUID]] = defaultdict(list)
    speakers = select(RoomMember.room_id, RoomMember.user_id).where(
        RoomMember.room_id.in_(ids), RoomMember.speaking
    )
    for rid, uid in (await db.execute(speakers.order_by(RoomMember.joined_at))).all():
        faces[rid].append(uid)
    going = set(
        (
            await db.scalars(
                select(RoomGoing.room_id).where(
                    RoomGoing.room_id.in_(ids), RoomGoing.user_id == user_id
                )
            )
        ).all()
    )
    line = set(
        (
            await db.scalars(
                select(RoomLine.room_id).where(
                    RoomLine.room_id.in_(ids), RoomLine.user_id == user_id
                )
            )
        ).all()
    )
    names: dict[uuid.UUID, tuple[str, str]] = {
        sid: (slug, title)
        for sid, slug, title in (
            await db.execute(
                select(Space.id, Space.slug, Space.title).where(
                    Space.id.in_({r.space_id for r in rooms if r.space_id})
                )
            )
        ).tuples()
    }
    people = await people_by_id(
        db, {u for v in hosts.values() for u in v} | {u for v in faces.values() for u in v[:FACES]}
    )

    def ps(uids: list[uuid.UUID]) -> list[PersonOut]:
        return [people[u] for u in uids if u in people]

    return [
        RoomOut(
            id=r.id,
            space_id=names[r.space_id][0] if r.space_id in names else "open",
            space_name=names[r.space_id][1] if r.space_id in names else "The porch",
            ends_at=r.ends_at,
            can_add_time=_can_add_time(r, now),
            host_approves_time=r.host_approves_time,
            title=r.title,
            topic=r.topic,
            hosts=ps(hosts[r.id]),
            cap=r.cap,
            here=here.get(r.id, 0),
            faces=ps(faces[r.id][:FACES]),
            starts_at=None if _started(r, now) else r.starts_at,
            going=r.id in going,
            in_line=r.id in line,
            closing=_closing_since(r, now) is not None,
            closes_at=_closes_at(r, now),
        )
        for r in rooms
    ]


async def list_rooms(db: AsyncSession, user_id: uuid.UUID) -> list[RoomOut]:
    """The porch first, then live rooms, then ones still to start."""
    rooms = list(
        (
            await db.scalars(
                select(Room).where(await _reachable(db, user_id)).order_by(Room.created_at)
            )
        ).all()
    )
    now = _now()
    rooms.sort(key=lambda r: (not r.porch, not _started(r, now), r.starts_at or r.created_at))
    return await _out(db, rooms, user_id)


async def room_of(db: AsyncSession, user_id: uuid.UUID) -> uuid.UUID | None:
    """Which room they are in, just reading (no check-in)."""
    return await db.scalar(select(RoomMember.room_id).where(RoomMember.user_id == user_id))


async def current(db: AsyncSession, user_id: uuid.UUID) -> uuid.UUID | None:
    """Which room you are in. The app asks every few seconds while it is open, so this is also how a
    room knows you are still there."""
    m = await _membership(db, user_id)
    if m is None:
        return None
    now = _now()
    if m.seen_at < now - timedelta(seconds=30):  # at most one write a half minute
        m.seen_at = now
        await db.commit()
    return m.room_id


def _voice(v: dict[str, Any] | None) -> RoomVoiceOut | None:
    if not v:
        return None
    storage = get_storage()
    key = v.get("key")
    url = storage.public_url(key) if key and storage else None
    return RoomVoiceOut(ref=v["ref"], secs=v["secs"], url=url)


def _msg(m: RoomMessage, people: dict[uuid.UUID, PersonOut]) -> MessageOut:
    return MessageOut(
        id=m.id,
        author=people[m.author_id],
        text=m.text,
        voice=_voice(m.voice),
        pinned=m.pinned,
        suggested=m.suggested,
        at=m.created_at,
    )


async def view(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> RoomViewOut:
    room = await _room(db, user_id, room_id)
    (out,) = await _out(db, [room], user_id)
    m = await _membership(db, user_id)
    joined = m is not None and m.room_id == room.id
    host = await _is_host(db, room.id, user_id)

    since = m.joined_at if joined and m else None
    chat: list[RoomMessage] = []
    if since is not None:
        newest = (
            select(RoomMessage)
            .where(RoomMessage.room_id == room.id, RoomMessage.created_at >= since)
            .order_by(RoomMessage.created_at.desc())
            .limit(CHAT_SHOWN)
        )
        chat = list(reversed((await db.scalars(newest)).all()))
    pins = list(
        (
            await db.scalars(
                select(RoomMessage)
                .where(RoomMessage.room_id == room.id, RoomMessage.pinned)
                .order_by(RoomMessage.created_at)
            )
        ).all()
    )
    asks: list[RoomMessage] = []
    if host:
        q = select(RoomMessage).where(
            RoomMessage.room_id == room.id, RoomMessage.suggested, RoomMessage.pinned == false()
        )
        asks = list((await db.scalars(q.order_by(RoomMessage.created_at))).all())
    notes = list(
        (
            await db.scalars(
                select(RoomNote).where(RoomNote.room_id == room.id).order_by(RoomNote.created_at)
            )
        ).all()
    )
    # nothing from anyone kept apart from you
    apart = await apart_ids(db, user_id)
    chat = [x for x in chat if x.author_id not in apart]
    pins = [x for x in pins if x.author_id not in apart]
    asks = [x for x in asks if x.author_id not in apart]
    notes = [n for n in notes if n.author_id not in apart]
    asker = room.time_asked_by if room.time_asked_minutes and joined else None
    people = await people_by_id(
        db,
        {x.author_id for x in [*chat, *pins, *asks]}
        | {n.author_id for n in notes}
        | ({asker} if asker else set()),
    )
    return RoomViewOut(
        room=out,
        joined=joined,
        speaking=joined and bool(m and m.speaking),
        is_host=host,
        messages=[_msg(x, people) for x in chat],
        pins=[_msg(x, people) for x in pins],
        notes=[NoteOut(id=n.id, author=people[n.author_id], text=n.text) for n in notes],
        pin_requests=[_msg(x, people) for x in asks],
        time_ask=(
            TimeAskOut(minutes=room.time_asked_minutes, by=people.get(asker) if asker else None)
            if room.time_asked_minutes and joined and _closing_since(room, _now()) is None
            else None
        ),
    )


async def _step_out(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Leave whatever room you are in; mark it empty if you were the last one."""
    m = await _membership(db, user_id)
    if m is None:
        return
    await db.delete(m)
    await db.flush()
    left = await db.scalar(select(func.count()).where(RoomMember.room_id == m.room_id))
    if not left:
        await db.execute(
            update(Room)
            .where(Room.id == m.room_id, Room.porch == false())
            .values(emptied_at=_now())
        )


async def join(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> None:
    room = await _room(
        db, user_id, room_id, lock=True
    )  # the lock keeps two people from taking the last place
    if _closing_since(room, _now()) is not None:
        raise not_found("That room is closing.")
    if not _started(room, _now()):
        raise AppError("not_started", "This room has not started yet.", 409)
    m = await _membership(db, user_id)
    if m is not None and m.room_id == room.id:
        return
    host = await _is_host(db, room.id, user_id)
    here = await db.scalar(select(func.count()).where(RoomMember.room_id == room.id)) or 0
    if here >= room.cap and not host:
        raise AppError("full", "This room is full right now.", 409)
    await _step_out(db, user_id)
    db.add(RoomMember(user_id=user_id, room_id=room.id, speaking=host))
    room.emptied_at = None
    await db.execute(
        delete(RoomLine).where(RoomLine.room_id == room.id, RoomLine.user_id == user_id)
    )
    await db.commit()


async def leave(db: AsyncSession, user_id: uuid.UUID) -> None:
    await _step_out(db, user_id)
    await db.commit()


async def speak(db: AsyncSession, user_id: uuid.UUID) -> None:
    _, m = await _current(db, user_id)
    m.speaking = True
    await db.commit()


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


async def toggle_line(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> bool:
    room = await _room(db, user_id, room_id)
    row = await db.get(RoomLine, (room.id, user_id))
    if row:
        await db.delete(row)
    else:
        db.add(RoomLine(room_id=room.id, user_id=user_id))
    await db.commit()
    return row is None


async def toggle_going(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> bool:
    room = await _room(db, user_id, room_id)
    row = await db.get(RoomGoing, (room.id, user_id))
    if row:
        await db.delete(row)
    else:
        db.add(RoomGoing(room_id=room.id, user_id=user_id))
    await db.commit()
    return row is None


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


async def close(db: AsyncSession, user_id: uuid.UUID) -> None:
    room = await _hosted(db, user_id)
    if room.porch:
        raise AppError("porch", "The porch stays open.", 409)
    if room.closing_at is None:
        room.closing_at = _now()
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
    rooms = await db.execute(delete(Room).where(or_(closed, empty)).returning(Room.id))
    ended = list(rooms.scalars())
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
