"""Phone notifications: a letter that has arrived, someone asking to be friends, a planned room they said they'd
come to, a post a friend sent, an invitation, a space of theirs opening. Never likes or comments.

What to send is written down in the same transaction as the thing it's about; the worker sends it. By then the
letter may have been read or taken away, so each one is checked again just before it goes.
"""

import json
import logging
import uuid
from datetime import UTC, datetime, time, timedelta
from typing import Literal

import httpx
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.modules.accounts.models import User
from app.modules.circle.models import FriendRequest, Friendship, Letter
from app.modules.push import webpush
from app.modules.push.models import PushDevice, PushWaiting
from app.modules.rooms.models import Room, RoomGoing, RoomMember
from app.modules.spaces.models import Space, SpaceMember
from app.timezones import zone

log = logging.getLogger(__name__)

NIGHT, MORNING = time(22), time(7)
DEVICES_MAX = 10
TRIES = 5
STALE = timedelta(hours=24)  # nobody wants yesterday's knock on the door
Kind = Literal[
    "letter",
    "friend_request",
    "friend_yes",
    "room_soon",
    "room_open",
    "room_moved",
    "room_off",
    "room_skip",
    "room_invite",
    "post_sent",
    "space_invite",
    "space_opened",
]
# These are only any use on time. They asked for them by saying they'd come, so they come at night too:
# a room at eleven needs its reminder at eleven.
ON_TIME = {"room_soon": timedelta(minutes=9), "room_open": timedelta(minutes=10)}


def later(
    db: AsyncSession, user_id: uuid.UUID, kind: Kind, about: uuid.UUID, who: str, due: datetime
) -> None:
    """Write down something to send. Joins the caller's transaction."""
    if get_settings().vapid_private_key:
        db.add(PushWaiting(user_id=user_id, kind=kind, about=about, who=who, due_at=due))


async def keep_device(
    db: AsyncSession,
    user_id: uuid.UUID,
    endpoint: str,
    p256dh: str,
    auth: str,
    quiet: bool,
    hide_names: bool,
) -> None:
    """This browser wants them (or changed its choices). A browser belongs to whoever is signed in on it now."""
    values = {
        "user_id": user_id,
        "p256dh": p256dh,
        "auth": auth,
        "quiet": quiet,
        "hide_names": hide_names,
    }
    # what was waiting for whoever used this browser before is not for this person
    old = await db.scalar(select(PushDevice).where(PushDevice.endpoint == endpoint))
    if old is not None and old.user_id != user_id:
        await db.delete(old)
        await db.flush()
    await db.execute(
        insert(PushDevice)
        .values(endpoint=endpoint, **values)
        .on_conflict_do_update(index_elements=[PushDevice.endpoint], set_=values)
    )
    extra = (
        select(PushDevice.id)
        .where(PushDevice.user_id == user_id)
        .order_by(PushDevice.created_at.desc())
        .offset(DEVICES_MAX)
    )
    await db.execute(delete(PushDevice).where(PushDevice.id.in_(extra)))
    await db.commit()


async def drop_device(db: AsyncSession, user_id: uuid.UUID, endpoint: str) -> None:
    await db.execute(
        delete(PushDevice).where(PushDevice.user_id == user_id, PushDevice.endpoint == endpoint)
    )
    await db.commit()


def wait_until(now: datetime, tz_name: str) -> datetime | None:
    """When quiet hours end where they live, or None if it isn't night there."""
    here = now.astimezone(zone(tz_name))
    if MORNING <= here.time() < NIGHT:
        return None
    day = here.date() + timedelta(days=1 if here.time() >= NIGHT else 0)
    return datetime.combine(day, MORNING, tzinfo=here.tzinfo).astimezone(UTC)


def words(
    kind: str, who: str, hide: bool, about: uuid.UUID | None = None, space: str = ""
) -> dict[str, str]:
    """`space`: the slug, for the ones about a space."""
    if kind == "post_sent":
        body = f"{who} sent you a post" if who and not hide else "Someone sent you a post"
        return {"body": body, "url": f"/sent/{about}"}
    if kind == "friend_yes":
        body = f"You and {who} are friends now" if who and not hide else "You have a new friend"
        return {"body": body, "url": f"/people/{about}"}
    if kind == "space_invite":
        return {"body": "Someone invited you to a space" if hide else who, "url": f"/space/{space}"}
    if kind == "space_opened":
        body = "A space you're in is open" if hide else f"{who} is open"
        return {"body": body, "url": f"/out-there?space={space}"}
    if kind == "room_invite":
        body = "Someone invited you to a room" if hide else who
        return {"body": body, "url": f"/rooms/{about}"}
    if kind.startswith("room_"):
        end = {"soon": "starts in 10 minutes", "open": "is open", "moved": "has a new time"}
        said = end.get(kind[5:], "is not happening any more")
        return {
            "body": f"{'A room' if hide else who} {said}",
            "url": "/updates" if kind in ("room_off", "room_skip") else f"/rooms/{about}",
        }
    if kind == "letter":
        body = f"A letter from {who} is here" if who and not hide else "A letter is here"
    else:
        body = f"{who} asked to be friends" if who and not hide else "Someone asked to be friends"
    return {"body": body, "url": "/circle"}


async def _is_leaving(db: AsyncSession, who: uuid.UUID) -> bool:
    """Deleting their account: nobody hears from them any more."""
    from app.modules.safety.rules import leaving

    return await db.scalar(leaving().where(User.id == who)) is not None


async def _still_true(db: AsyncSession, w: PushWaiting) -> bool:
    if w.kind == "letter":
        lt = await db.get(Letter, w.about, populate_existing=True)
        if lt is None or lt.opened_at is not None or lt.returned_at is not None:
            return False
        return not await _is_leaving(db, lt.from_id)
    if w.kind in ("room_off", "room_skip"):
        return True
    if w.kind == "post_sent":
        from app.modules.posts.sending import still_waiting  # it uses this module

        return await still_waiting(db, w.user_id, w.about)
    if w.kind == "friend_yes":
        a, b = sorted((w.user_id, w.about))
        still = await db.get(Friendship, (a, b), populate_existing=True) is not None
        return still and not await _is_leaving(db, w.about)
    if w.kind in ("space_invite", "space_opened"):
        space = await db.get(Space, w.about, populate_existing=True)
        inside = await db.get(SpaceMember, (w.about, w.user_id), populate_existing=True)
        if space is None or space.status != "open":
            return False
        return inside is None if w.kind == "space_invite" else inside is not None
    if w.kind == "room_invite":
        room = await db.get(Room, w.about, populate_existing=True)
        there = await db.get(RoomMember, w.user_id, populate_existing=True)
        return (
            room is not None
            and room.closing_at is None
            and not (room.ends_at and room.ends_at <= datetime.now(UTC))
            and (there is None or there.room_id != room.id)
        )
    if w.kind.startswith("room_"):
        room = await db.get(Room, w.about, populate_existing=True)
        going = await db.get(RoomGoing, (w.about, w.user_id), populate_existing=True)
        if room is None or going is None or room.starts_at is None or room.closing_at is not None:
            return False
        started = room.starts_at <= datetime.now(UTC)
        return started if w.kind == "room_open" else not started
    asked = await db.get(FriendRequest, w.about, populate_existing=True)
    return asked is not None and not await _is_leaving(db, asked.from_id)


async def send_due(db: AsyncSession, http: httpx.AsyncClient) -> int:
    """Send what's due. Taken off the pile for five minutes while it's sent, so two workers never both send it,
    and one that stops halfway leaves it to be tried again."""
    if not get_settings().vapid_private_key:
        return 0
    now = datetime.now(UTC)
    mine = (
        select(PushWaiting.id)
        .where(PushWaiting.due_at <= now)
        .order_by(PushWaiting.due_at)
        .limit(100)
        .with_for_update(skip_locked=True)
    )
    rows = list(await db.scalars(select(PushWaiting).where(PushWaiting.id.in_(mine))))
    db.expunge_all()  # plain records from here: one failing must not disturb the rest
    due = {w.id: (w, w.due_at) for w in rows}
    if not due:
        return 0
    await db.execute(
        update(PushWaiting)
        .where(PushWaiting.id.in_(due))
        .values(due_at=now + timedelta(minutes=5))
        .execution_options(synchronize_session=False)
    )
    await db.commit()
    sent = 0
    for w, was in due.values():
        try:
            sent += await _send_one(db, http, w, was, now)
        except Exception:
            await db.rollback()
            log.exception("a notification could not be sent; trying again soon")
    return sent


async def _send_one(
    db: AsyncSession, http: httpx.AsyncClient, w: PushWaiting, was: datetime, now: datetime
) -> int:
    done = delete(PushWaiting).where(PushWaiting.id == w.id)
    keep = ON_TIME.get(w.kind, STALE)
    if now - was > keep or not await _still_true(db, w):
        await db.execute(done)
        await db.commit()
        return 0
    q = select(PushDevice).where(PushDevice.user_id == w.user_id)
    if w.device_id is not None:
        q = q.where(PushDevice.id == w.device_id)
    devices = list(await db.scalars(q))
    tz = await db.scalar(select(User.timezone).where(User.id == w.user_id)) or "UTC"
    morning = wait_until(now, tz)
    sent = 0

    def hold(d: PushDevice, due: datetime, tries: int) -> None:
        db.add(
            PushWaiting(
                user_id=w.user_id,
                device_id=d.id,
                kind=w.kind,
                about=w.about,
                who=w.who,
                due_at=due,
                tries=tries,
            )
        )

    # one notification per room: "it's open" takes the place of "it's soon"
    tag = f"{'room' if w.kind.startswith('room_') else w.kind}-{w.about}"
    slug = ""
    if w.kind.startswith("space_"):
        slug = await db.scalar(select(Space.slug).where(Space.id == w.about)) or ""
    for d in devices:
        if d.quiet and morning is not None and w.kind not in ON_TIME:
            hold(d, morning, w.tries)
            continue
        said = words(w.kind, w.who, d.hide_names, w.about, slug)
        message = json.dumps({**said, "tag": tag})
        try:
            status = await webpush.send(
                http, d.endpoint, d.p256dh, d.auth, message.encode(), int(keep.total_seconds())
            )
        except httpx.HTTPError:
            status = 503
        if status in (404, 410):
            await db.delete(d)  # they removed the app, or said no in the browser's settings
        elif status == 429 or status >= 500:
            if w.tries + 1 < TRIES:
                hold(d, now + timedelta(minutes=2 ** (w.tries + 1)), w.tries + 1)
        elif status >= 400:
            log.error("a notification was refused: %s from %s", status, d.endpoint.split("/")[2])
        else:
            sent += 1
    await db.execute(done)
    await db.commit()
    return sent
