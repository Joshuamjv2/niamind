"""Rooms that come round every week. Once this week's is over it is deleted like any room, chat and all, and the
next one is planned with the same id: its link, its code and its place in people's circles go on working.

It stops when a host stops it, when whoever started it leaves the space, or when nobody has come three weeks
running.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.rooms.common import _now
from app.modules.rooms.models import Room, RoomGoing, RoomHost, RoomPass, RoomRemoved
from app.modules.spaces.models import Space, SpaceMember
from app.modules.updates import service as updates

GIVE_UP = 3
KEEP = (
    Room.id,
    Room.space_id,
    Room.title,
    Room.topic,
    Room.cap,
    Room.created_by,
    Room.host_approves_time,
    Room.knock,
    Room.code,
    Room.weekly_tz,
    Room.weekly_minutes,
)


@dataclass
class Again:
    """What a weekly room hands on to the next one."""

    room: dict[str, object]
    starts_at: datetime
    missed: int
    hosts: list[uuid.UUID]
    passes: list[tuple[uuid.UUID, bool]]
    removed: list[uuid.UUID]


def next_time(was: datetime, tz: str, now: datetime) -> datetime:
    """The same day and time a week on, by the host's clock (which may have changed for summer), and not gone by."""
    try:
        zone = ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError):
        zone = ZoneInfo("UTC")
    at = was.astimezone(zone)
    while at <= now:
        at += timedelta(days=7)
    return at if at.astimezone(was.tzinfo) != was else at + timedelta(days=7)


async def before_it_goes(db: AsyncSession, ids: list[uuid.UUID]) -> list[Again]:
    """Call before deleting these rooms; `plan` what it answers afterwards."""
    out = []
    rows = await db.execute(
        select(*KEEP, Room.starts_at, Room.weekly_missed).where(
            Room.id.in_(ids), Room.weekly_tz.is_not(None), Room.starts_at.is_not(None)
        )
    )
    for row in rows.mappings().all():
        rid = row["id"]
        hosts = await db.scalars(select(RoomHost.user_id).where(RoomHost.room_id == rid))
        passes = await db.execute(
            select(RoomPass.user_id, RoomPass.ok).where(RoomPass.room_id == rid)
        )
        removed = await db.scalars(select(RoomRemoved.user_id).where(RoomRemoved.room_id == rid))
        out.append(
            Again(
                {c.key: row[c.key] for c in KEEP},
                row["starts_at"],
                row["weekly_missed"],
                list(hosts),
                [(u, ok) for u, ok in passes],
                list(removed),
            )
        )
    return out


async def plan(db: AsyncSession, a: Again, *, skipped: bool = False) -> bool:
    """Next week's, unless there's no longer anyone to host it. The caller commits."""
    missed = a.missed if skipped else a.missed + 1
    space = await db.get(Space, a.room["space_id"], populate_existing=True)
    still_in = set(
        await db.scalars(
            select(SpaceMember.user_id).where(
                SpaceMember.space_id == a.room["space_id"], SpaceMember.user_id.in_(a.hosts)
            )
        )
    )
    if (
        missed >= GIVE_UP
        or space is None
        or space.status != "open"
        or a.room["created_by"] not in still_in
    ):
        return False
    rid, minutes = a.room["id"], a.room["weekly_minutes"]
    assert isinstance(rid, uuid.UUID) and isinstance(minutes, int)
    starts = next_time(a.starts_at, str(a.room["weekly_tz"]), _now())
    if not skipped:  # what was said about the last one is over, invites too
        await updates.forget_room(db, rid)
    await db.execute(
        insert(Room).values(
            **a.room,
            starts_at=starts,
            ends_at=starts + timedelta(minutes=minutes),
            weekly_missed=max(missed, 0),
            reminded=0,
        )
    )
    people = [{"room_id": rid, "user_id": u} for u in a.hosts if u in still_in]
    await db.execute(insert(RoomHost), people)
    await db.execute(insert(RoomGoing), people)
    if a.passes:
        await db.execute(
            insert(RoomPass), [{"room_id": rid, "user_id": u, "ok": ok} for u, ok in a.passes]
        )
    if a.removed:
        await db.execute(insert(RoomRemoved), [{"room_id": rid, "user_id": u} for u in a.removed])
    return True
