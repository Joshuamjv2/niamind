import uuid

from fastapi import APIRouter, Query, Request, Response

from app import live
from app.config import get_settings
from app.errors import AppError
from app.modules.accounts.deps import ConfirmedUser, CurrentUser, Session, StaffUser
from app.modules.accounts.people import PersonOut
from app.modules.rooms import invites, service
from app.modules.rooms.schemas import (
    CapIn,
    CapOut,
    CodeIn,
    CodeOut,
    CreatedOut,
    CurrentOut,
    DoorIn,
    EndsOut,
    InviteIn,
    JoinedOut,
    KnockIn,
    MessageIn,
    MoreTimeIn,
    MoveIn,
    NoteIn,
    OpenRoomIn,
    OutsideOut,
    ReactIn,
    RoomAboutIn,
    RoomOut,
    RoomViewOut,
    ToggleOut,
)
from app.redis import Cache
from app.security import ratelimit

router = APIRouter(prefix="/v1/rooms", tags=["rooms"])
mine = APIRouter(prefix="/v1/me/room", tags=["rooms"])
admin = APIRouter(prefix="/v1/admin/rooms", tags=["admin"])
NO_CONTENT = Response(status_code=204)


async def _tell(db: Session, *rooms: uuid.UUID | None, list_too: bool = True) -> None:
    ids = [r for r in rooms if r]
    where = await service.spaces_of(db, ids) if list_too else None
    await live.room_changed(*ids, list_too=list_too, spaces=where)


async def _inside(db: Session, user_id: uuid.UUID, *, list_too: bool = False) -> None:
    """Live nudge for the room they are in: everyone there refreshes it."""
    await _tell(db, await service.room_of(db, user_id), list_too=list_too)


async def _moved(db: Session, user_id: uuid.UUID, was: uuid.UUID | None) -> None:
    """They joined, left or opened a room: both rooms, the list of rooms, and their own app (to follow it)."""
    await _tell(db, was, await service.room_of(db, user_id))
    await live.user_changed(user_id, "room")


@admin.get("", response_model=list[RoomOut])
async def every_room(db: Session, user: StaffUser) -> list[RoomOut]:
    """The team: every room on now or coming up."""
    return await service.all_rooms(db, user.id)


@router.get("", response_model=list[RoomOut])
async def list_rooms(db: Session, user: CurrentUser) -> list[RoomOut]:
    """The porch, plus rooms in the spaces you are in. Polled; a websocket later."""
    return await service.list_rooms(db, user.id)


@router.post("", response_model=CreatedOut, status_code=201)
async def open_room(body: OpenRoomIn, db: Session, user: ConfirmedUser, redis: Cache) -> CreatedOut:
    """Open a room in one of your spaces. You host it, and you are in it (unless it starts later)."""
    await ratelimit.enforce(
        redis, f"rl:room-open:{user.id}", get_settings().rooms_opened_per_day, 86_400
    )
    was = await service.room_of(db, user.id)
    rid = await service.open_room(db, user.id, body)
    await _moved(db, user.id, was)
    return CreatedOut(id=rid)


@router.post("/enter", response_model=CreatedOut)
async def enter(
    body: CodeIn, request: Request, db: Session, user: CurrentUser, redis: Cache
) -> CreatedOut:
    """Give a private room's code: answers with the room, which you can now join. `wrong_code`."""
    key, limit = f"rl:room-code:{user.id}", get_settings().room_wrong_codes_per_hour
    await ratelimit.ensure_below(redis, key, limit)
    rid = await service.give_code(db, user.id, body.code)
    if rid is None:
        await ratelimit.enforce(redis, key, limit, 3600)
        raise AppError("wrong_code", "That code doesn’t open a room.", 404)
    return CreatedOut(id=rid)


@router.get("/{room_id}", response_model=RoomViewOut)
async def view(room_id: uuid.UUID, db: Session, user: CurrentUser) -> RoomViewOut:
    """A room as you see it: chat from when you came in, pins and shared notes; pin requests if you host."""
    return await service.view(db, user.id, room_id)


@router.get("/{room_id}/outside", response_model=OutsideOut)
async def from_outside(room_id: uuid.UUID, db: Session, user: CurrentUser) -> OutsideOut:
    """A room whose space you aren't in, from its link: join the space to go in."""
    return await invites.from_outside(db, user.id, room_id)


@router.get("/{room_id}/invites", response_model=list[PersonOut])
async def could_invite(room_id: uuid.UUID, db: Session, user: CurrentUser) -> list[PersonOut]:
    """Friends you could invite to it. `not_host`: a private room."""
    return await invites.could(db, user.id, room_id)


@router.post("/{room_id}/invites", status_code=204)
async def invite(
    room_id: uuid.UUID, body: InviteIn, db: Session, user: ConfirmedUser, redis: Cache
) -> Response:
    """Invite friends to a room. The answer is the same whoever it reached. `not_host`, `not_friends`."""
    await ratelimit.enforce(redis, f"rl:room-invites:{user.id}", 40, 86_400)
    await invites.invite(db, user, room_id, set(body.to))
    return NO_CONTENT


@router.patch("/{room_id}", status_code=204)
async def move(
    room_id: uuid.UUID, body: MoveIn, db: Session, user: CurrentUser, redis: Cache
) -> Response:
    """Hosts only, before it starts: another time. Everyone who said they'd come is told. `already_open`."""
    await ratelimit.enforce(redis, f"rl:room-move:{user.id}", 10, 3600)
    await service.move(db, user.id, room_id, body.starts_at)
    await _tell(db, room_id)
    return NO_CONTENT


@router.delete("/{room_id}", status_code=204)
async def call_off(
    room_id: uuid.UUID, db: Session, user: CurrentUser, only_this: bool = False
) -> Response:
    """Hosts only, before it starts: it won't happen. Everyone who said they'd come is told. `already_open`.
    A weekly room stops for good, or with `only_this` skips this week."""
    where = await service.spaces_of(db, [room_id])
    await service.call_off(db, user.id, room_id, only_this)
    await live.room_changed(room_id, list_too=True, spaces=where)
    return NO_CONTENT


@router.post("/{room_id}/join", response_model=JoinedOut)
async def join(room_id: uuid.UUID, db: Session, user: CurrentUser, redis: Cache) -> JoinedOut:
    """Come in listening. Moves you out of any other room. While a host is in, you knock and wait instead, until
    they let you in; then join again. `full`, `not_started`, `removed`."""
    await ratelimit.enforce(redis, f"rl:room-join:{user.id}", 60, 60)
    was = await service.room_of(db, user.id)
    if not await service.join(db, user.id, room_id):
        await _tell(db, room_id, list_too=False)
        return JoinedOut(waiting=True)
    await _moved(db, user.id, was)
    return JoinedOut(waiting=False)


@router.delete("/{room_id}/knock", status_code=204)
async def stop_waiting(room_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    """Walk away from the door."""
    await service.stop_waiting(db, user.id, room_id)
    await _tell(db, room_id, list_too=False)
    return NO_CONTENT


@router.post("/{room_id}/line", response_model=ToggleOut)
async def line(room_id: uuid.UUID, db: Session, user: CurrentUser, redis: Cache) -> ToggleOut:
    """Wait for a place in a full room, or stop waiting. `not_started`, `code_needed`."""
    await ratelimit.enforce(redis, f"rl:room-tap:{user.id}", 60, 60)
    on = await service.toggle_line(db, user.id, room_id)
    await _tell(db, room_id)
    return ToggleOut(on=on)


@router.post("/{room_id}/going", response_model=ToggleOut)
async def going(room_id: uuid.UUID, db: Session, user: CurrentUser, redis: Cache) -> ToggleOut:
    """Say you will come to a room that has not started, or take it back."""
    await ratelimit.enforce(redis, f"rl:room-tap:{user.id}", 60, 60)
    on = await service.toggle_going(db, user.id, room_id)
    await _tell(db, room_id)
    return ToggleOut(on=on)


@mine.get("", response_model=CurrentOut)
async def current(db: Session, user: CurrentUser) -> CurrentOut:
    return CurrentOut(id=await service.current(db, user.id))


@mine.patch("", response_model=CapOut)
async def set_cap(body: CapIn, db: Session, user: CurrentUser) -> CapOut:
    """Hosts only. Never below the people already inside."""
    cap = await service.set_cap(db, user.id, body.cap)
    await _inside(db, user.id, list_too=True)
    return CapOut(cap=cap)


@mine.put("/about", status_code=204)
async def set_about(body: RoomAboutIn, db: Session, user: CurrentUser, redis: Cache) -> Response:
    """Hosts only: its name and what it's about, while it's on."""
    await ratelimit.enforce(redis, f"rl:room-about:{user.id}", 20, 3600)
    await service.set_about(db, user.id, body.title, body.topic)
    await _inside(db, user.id, list_too=True)
    return NO_CONTENT


@mine.post("/code", response_model=CodeOut)
async def new_code(db: Session, user: CurrentUser) -> CodeOut:
    """Hosts only: a new code. The old one, and links with it, stop working."""
    code = await service.new_code(db, user.id)
    await _inside(db, user.id)
    return CodeOut(code=code)


@mine.post("/private", response_model=CodeOut)
async def make_private(db: Session, user: CurrentUser) -> CodeOut:
    """Hosts only: from now on people need its code. Whoever is in, or said they'd come, still can. It can't be
    undone: people talk there knowing it's private."""
    code = await service.make_private(db, user.id)
    await _inside(db, user.id, list_too=True)
    return CodeOut(code=code)


@mine.put("/knock", status_code=204)
async def set_knock(body: KnockIn, db: Session, user: CurrentUser) -> Response:
    """Hosts only: people knock and a host lets them in, or they come straight in."""
    await service.set_knock(db, user.id, body.on)
    await _inside(db, user.id, list_too=True)
    return NO_CONTENT


@mine.post("/leave", status_code=204)
async def leave(db: Session, user: CurrentUser) -> Response:
    was = await service.room_of(db, user.id)
    await service.leave(db, user.id)
    await _moved(db, user.id, was)
    return NO_CONTENT


@mine.post("/door", status_code=204)
async def answer_door(body: DoorIn, db: Session, user: CurrentUser) -> Response:
    """Hosts only: let someone in, or everyone waiting, or not now."""
    for u in await service.answer_door(db, user.id, body.who, body.yes):
        await live.user_changed(u, "room")
    await _inside(db, user.id)
    return NO_CONTENT


@mine.delete("/people/{user_id}", status_code=204)
async def remove_person(user_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    """Hosts only: out straight away, and never back into this room. `is_host`, `porch`."""
    await service.remove_person(db, user.id, user_id)
    await _inside(db, user.id, list_too=True)
    await live.user_changed(user_id, "room")
    return NO_CONTENT


@mine.post("/speak", status_code=204)
async def speak(db: Session, user: CurrentUser) -> Response:
    """Step forward: people can see you now, and you can write."""
    await service.speak(db, user.id)
    await _inside(db, user.id)
    return NO_CONTENT


@mine.post("/messages", response_model=CreatedOut, status_code=201)
async def send(body: MessageIn, db: Session, user: ConfirmedUser, redis: Cache) -> CreatedOut:
    await ratelimit.enforce(
        redis, f"rl:room-msg:{user.id}", get_settings().room_messages_per_minute, 60
    )
    mid = await service.send(db, user.id, body)
    await _inside(db, user.id)
    return CreatedOut(id=mid)


@mine.post("/voice", response_model=CreatedOut, status_code=201)
async def send_voice(
    request: Request, db: Session, user: ConfirmedUser, redis: Cache, secs: int = Query(ge=1, le=60)
) -> CreatedOut:
    """A voice note for the room: send the recording itself as the body (audio/webm, ogg, mp4, mpeg or aac),
    up to a minute. Everyone in the room can play it; it is deleted with the room's chat. `bad_audio`, `too_big`."""
    limit = get_settings().room_voice_max_bytes
    if int(request.headers.get("content-length") or 0) > limit:
        raise AppError("too_big", "That recording is too long to send.", 413)
    await ratelimit.enforce(
        redis, f"rl:room-msg:{user.id}", get_settings().room_messages_per_minute, 60
    )
    data = await request.body()
    if not data or len(data) > limit:
        raise AppError(
            "too_big" if data else "bad_audio",
            "That recording could not be sent.",
            413 if data else 415,
        )
    msg = await service.send_voice(db, user.id, data, request.headers.get("content-type", ""), secs)
    await _inside(db, user.id)
    return CreatedOut(id=msg)


@mine.put("/messages/{msg_id}/reaction", status_code=204)
async def react(
    msg_id: uuid.UUID, body: ReactIn, db: Session, user: CurrentUser, redis: Cache
) -> Response:
    """Put an emoji on a message, or take yours off."""
    await ratelimit.enforce(redis, f"rl:react:{user.id}", 60, 60)
    await service.react(db, user.id, msg_id, body.emoji, body.on)
    await _inside(db, user.id)
    return NO_CONTENT


@mine.post("/messages/{msg_id}/suggest-pin", status_code=204)
async def suggest_pin(msg_id: uuid.UUID, db: Session, user: CurrentUser, redis: Cache) -> Response:
    await ratelimit.enforce(redis, f"rl:room-tap:{user.id}", 60, 60)
    await service.suggest_pin(db, user.id, msg_id)
    await _inside(db, user.id)
    return NO_CONTENT


@mine.delete("/messages/{msg_id}/suggest-pin", status_code=204)
async def dismiss_pin(msg_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    """Hosts only: not now."""
    await service.dismiss_pin(db, user.id, msg_id)
    await _inside(db, user.id)
    return NO_CONTENT


@mine.put("/messages/{msg_id}/pin", status_code=204)
async def pin(msg_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_pinned(db, user.id, msg_id, True)
    await _inside(db, user.id)
    return NO_CONTENT


@mine.delete("/messages/{msg_id}/pin", status_code=204)
async def unpin(msg_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.set_pinned(db, user.id, msg_id, False)
    await _inside(db, user.id)
    return NO_CONTENT


@mine.post("/notes", status_code=204)
async def share_note(body: NoteIn, db: Session, user: ConfirmedUser, redis: Cache) -> Response:
    """For people in the conversation, like writing: `listening`, `closing`."""
    await ratelimit.enforce(
        redis, f"rl:room-msg:{user.id}", get_settings().room_messages_per_minute, 60
    )
    await service.share_note(db, user.id, body.text)
    await _inside(db, user.id)
    return NO_CONTENT


@mine.post("/more-time", response_model=EndsOut)
async def more_time(body: MoreTimeIn, db: Session, user: CurrentUser) -> EndsOut:
    """Anyone inside, in the room's last 10 minutes: add 15, 30 or 60 minutes, never past two hours
    from now. `not_yet` earlier than that. Where the host approves added time, anyone who isn't a host
    only asks (`asked`: true) and a host says yes or no."""
    ends, asked = await service.more_time(db, user.id, body.minutes)
    await _inside(db, user.id, list_too=not asked)
    return EndsOut(ends_at=ends, asked=asked)


@mine.post("/more-time/yes", response_model=EndsOut)
async def more_time_yes(db: Session, user: CurrentUser) -> EndsOut:
    """Hosts only, in a room where the host approves added time: give the time someone asked for.
    `no_ask` if nobody is asking."""
    ends = await service.answer_time(db, user.id, True)
    await _inside(db, user.id, list_too=True)
    return EndsOut(ends_at=ends)


@mine.post("/more-time/no", status_code=204)
async def more_time_no(db: Session, user: CurrentUser) -> Response:
    """Hosts only: not this time. `no_ask` if nobody is asking."""
    await service.answer_time(db, user.id, False)
    await _inside(db, user.id)
    return NO_CONTENT


@mine.post("/close", status_code=204)
async def close(db: Session, user: CurrentUser) -> Response:
    """Hosts only. Everyone gets a heads-up; a minute later the room and its chat are gone."""
    await service.close(db, user.id)
    await _inside(db, user.id, list_too=True)
    return NO_CONTENT
