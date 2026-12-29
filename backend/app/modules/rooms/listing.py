"""Seeing rooms: the list, which room you're in, and a room as you see it from inside."""

import uuid
from collections import defaultdict
from datetime import timedelta
from typing import Any

from sqlalchemy import false, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.media.storage import get_storage
from app.modules.rooms import door
from app.modules.rooms.common import (
    CHAT_SHOWN,
    FACES,
    _closes_at,
    _closing_since,
    _is_host,
    _let_in,
    _membership,
    _now,
    _reachable,
    _room,
    _started,
)
from app.modules.rooms.models import (
    Room,
    RoomGoing,
    RoomHost,
    RoomLine,
    RoomMember,
    RoomMessage,
    RoomNote,
    RoomPass,
    RoomReaction,
)
from app.modules.rooms.schemas import (
    CAP_MAX,
    MessageOut,
    NoteOut,
    ReactionOut,
    RoomOut,
    RoomViewOut,
    RoomVoiceOut,
    TimeAskOut,
)
from app.modules.safety.rules import apart_ids
from app.modules.spaces.models import Space


async def _out(
    db: AsyncSession, rooms: list[Room], user_id: uuid.UUID, everyone: bool = False
) -> list[RoomOut]:
    """`everyone`: all who are talking, for the room itself; a list shows the first few."""
    most = CAP_MAX if everyone else FACES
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
        )
    }
    people = await people_by_id(
        db, {u for v in hosts.values() for u in v} | {u for v in faces.values() for u in v[:most]}
    )

    passes = set(
        await db.scalars(
            select(RoomPass.room_id).where(RoomPass.room_id.in_(ids), RoomPass.user_id == user_id)
        )
    )

    def inside(r: Room) -> bool:
        return r.code is None or r.id in passes or user_id in hosts[r.id]

    def ps(uids: list[uuid.UUID]) -> list[PersonOut]:
        return [people[u] for u in uids if u in people]

    return [
        RoomOut(
            id=r.id,
            space_id=names[r.space_id][0] if r.space_id in names else "open",
            space_name=names[r.space_id][1] if r.space_id in names else "The porch",
            ends_at=r.ends_at,
            host_approves_time=r.host_approves_time,
            knock=r.knock and not r.porch,
            title=r.title,
            # from outside a private room: its name, its host and how many are in, no more
            topic=r.topic if inside(r) else "",
            hosts=ps(hosts[r.id]),
            cap=r.cap,
            here=here.get(r.id, 0),
            faces=ps(faces[r.id][:most]) if inside(r) else [],
            private=r.code is not None,
            weekly=r.weekly_tz is not None,
            let_in=inside(r),
            code=r.code if user_id in hosts[r.id] else None,
            starts_at=None if _started(r, now) else r.starts_at,
            opened_at=(r.starts_at or r.created_at) if _started(r, now) else None,
            going=r.id in going,
            in_line=r.id in line,
            closing=_closing_since(r, now) is not None,
            closes_at=_closes_at(r, now),
        )
        for r in rooms
    ]


async def list_rooms(db: AsyncSession, user_id: uuid.UUID) -> list[RoomOut]:
    """The porch first, then live rooms, then ones still to start. One that's closing, or that everybody has left,
    is over: only whoever is still in it sees it."""
    mine = await room_of(db, user_id)
    rooms = list(
        (
            await db.scalars(
                select(Room).where(await _reachable(db, user_id)).order_by(Room.created_at)
            )
        ).all()
    )
    now = _now()
    rooms = [
        r
        for r in rooms
        if r.id == mine or (r.emptied_at is None and _closing_since(r, now) is None)
    ]
    rooms.sort(key=lambda r: (not r.porch, not _started(r, now), r.starts_at or r.created_at))
    return await _out(db, rooms, user_id)


async def all_rooms(db: AsyncSession, user_id: uuid.UUID) -> list[RoomOut]:
    """For the team: every room, private ones and ones in private spaces too, live first. Where it is, who hosts it
    and how many are in; never what it's about, who's there, or its code."""
    rooms = list((await db.scalars(select(Room).order_by(Room.created_at.desc()))).all())
    now = _now()
    rooms.sort(key=lambda r: (not _started(r, now), r.starts_at or r.created_at))
    return [
        r.model_copy(update={"topic": "", "faces": [], "code": None})
        for r in await _out(db, rooms, user_id)
    ]


async def room_of(db: AsyncSession, user_id: uuid.UUID) -> uuid.UUID | None:
    """Which room they are in, just reading (no check-in)."""
    return await db.scalar(select(RoomMember.room_id).where(RoomMember.user_id == user_id))


async def spaces_of(db: AsyncSession, room_ids: list[uuid.UUID]) -> list[str] | None:
    """The spaces these rooms are in ("open": the porch). None if one is gone already."""
    rows = (
        await db.execute(
            select(Room.id, Space.slug)
            .outerjoin(Space, Space.id == Room.space_id)
            .where(Room.id.in_(room_ids))
        )
    ).all()
    return sorted({slug or "open" for _, slug in rows}) if len(rows) == len(set(room_ids)) else None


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


def _msg(
    m: RoomMessage,
    people: dict[uuid.UUID, PersonOut],
    reactions: dict[uuid.UUID, list[ReactionOut]],
) -> MessageOut:
    return MessageOut(
        id=m.id,
        author=people[m.author_id],
        text=m.text,
        voice=_voice(m.voice),
        pinned=m.pinned,
        suggested=m.suggested,
        at=m.created_at,
        reactions=reactions.get(m.id, []),
    )


async def _reactions(
    db: AsyncSession, ids: set[uuid.UUID], me: uuid.UUID, apart: set[uuid.UUID]
) -> dict[uuid.UUID, list[ReactionOut]]:
    """What's on each message, first put first. Never from anyone kept apart from you."""
    rows = list(
        await db.scalars(
            select(RoomReaction)
            .where(RoomReaction.message_id.in_(ids), RoomReaction.user_id.not_in(apart))
            .order_by(RoomReaction.created_at, RoomReaction.user_id)
        )
    )
    people = await people_by_id(db, {r.user_id for r in rows})
    out: dict[uuid.UUID, dict[str, ReactionOut]] = defaultdict(dict)
    for r in rows:
        if r.user_id not in people:
            continue
        one = out[r.message_id].setdefault(r.emoji, ReactionOut(emoji=r.emoji, mine=False, by=[]))
        one.mine = one.mine or r.user_id == me
        one.by.append("You" if r.user_id == me else people[r.user_id].name.split(" ")[0])
    return {m: list(v.values()) for m, v in out.items()}


async def view(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> RoomViewOut:
    room = await _room(db, user_id, room_id)
    (out,) = await _out(db, [room], user_id, everyone=True)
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
    let_in = await _let_in(db, room, user_id)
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
    if not let_in:
        pins, notes = [], []
    # nothing from anyone kept apart from you
    apart = await apart_ids(db, user_id)
    chat = [x for x in chat if x.author_id not in apart]
    pins = [x for x in pins if x.author_id not in apart]
    asks = [x for x in asks if x.author_id not in apart]
    notes = [n for n in notes if n.author_id not in apart]
    at_door, listening = [], []
    if host and joined:
        at_door = [u for u in await door.waiting(db, room.id) if u not in apart]
        q_in = select(RoomMember.user_id).where(
            RoomMember.room_id == room.id, RoomMember.speaking.is_(False)
        )
        listening = list(await db.scalars(q_in.order_by(RoomMember.joined_at)))
    free = joined or await door.open_to(db, room, user_id)
    keeper = None if free else await door.host_here(db, room.id)
    asker = room.time_asked_by if room.time_asked_minutes and joined else None
    people = await people_by_id(
        db,
        {x.author_id for x in [*chat, *pins, *asks]}
        | {n.author_id for n in notes}
        | set(at_door)
        | set(listening)
        | ({asker} if asker else set())
        | ({keeper} if keeper else set()),
    )
    on = await _reactions(db, {x.id for x in [*chat, *pins, *asks]}, user_id, set(apart))
    return RoomViewOut(
        room=out,
        joined=joined,
        speaking=joined and bool(m and m.speaking),
        is_host=host,
        messages=[_msg(x, people, on) for x in chat],
        pins=[_msg(x, people, on) for x in pins],
        notes=[NoteOut(id=n.id, author=people[n.author_id], text=n.text) for n in notes],
        pin_requests=[_msg(x, people, on) for x in asks],
        door=None if joined else await door.still_there(db, room.id, user_id),
        keeper=people[keeper].name if keeper in people else None,
        knocks=[people[u] for u in at_door if u in people],
        listeners=[people[u] for u in listening if u in people],
        time_ask=(
            TimeAskOut(minutes=room.time_asked_minutes, by=people.get(asker) if asker else None)
            if room.time_asked_minutes and joined and _closing_since(room, _now()) is None
            else None
        ),
    )
