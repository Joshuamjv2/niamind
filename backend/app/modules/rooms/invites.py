"""Inviting people to a room: friends under their bell, anyone else with a link (its page is in pages/router.py).

Anyone who can go into a room may invite to it; a private one, only its hosts, and the invite is the way in.
Nothing says who came because of it, or who didn't.
"""

import uuid

from sqlalchemy import exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.modules.accounts.models import User
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.circle.service import friend_ids
from app.modules.push import service as push
from app.modules.rooms import door
from app.modules.rooms.common import _closing_since, _is_host, _now, _room
from app.modules.rooms.models import Room, RoomHost, RoomMember, RoomRemoved
from app.modules.rooms.schemas import OutsideOut
from app.modules.safety.models import SpaceRemoval
from app.modules.safety.rules import kept_apart
from app.modules.spaces.models import Space
from app.modules.updates import service as updates
from app.modules.updates.models import Update


async def _mine_to_share(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> Room:
    room = await _room(db, user_id, room_id)
    if _closing_since(room, _now()) is not None:
        raise not_found("That room is closing.")
    if room.code is not None and not await _is_host(db, room.id, user_id):
        raise AppError("not_host", "Only its host can invite to a private room.", 403)
    return room


async def could(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> list[PersonOut]:
    """Your friends, without the ones you can see are in it. A friend who is only listening stays on the list:
    leaving them out would give them away."""
    room = await _mine_to_share(db, user_id, room_id)
    ids = set(await friend_ids(db, user_id))
    ids -= set(
        await db.scalars(
            select(RoomMember.user_id).where(RoomMember.room_id == room.id, RoomMember.speaking)
        )
    )
    ids -= set(await db.scalars(select(RoomHost.user_id).where(RoomHost.room_id == room.id)))
    return sorted((await people_by_id(db, ids)).values(), key=lambda p: p.name.lower())


async def invite(db: AsyncSession, me: User, room_id: uuid.UUID, to: set[uuid.UUID]) -> None:
    """One line under their bell, once, and on their phone if they want those. The answer is the same whoever
    it reached: someone apart from its host, or taken out of its space, just doesn't hear."""
    room = await _mine_to_share(db, me.id, room_id)
    if not to <= set(await friend_ids(db, me.id)):
        raise AppError("not_friends", "You can invite people in your circle.", 403)
    apart = exists().where(RoomHost.room_id == room.id, kept_apart(User.id, RoomHost.user_id))
    gone = or_(
        exists().where(SpaceRemoval.space_id == room.space_id, SpaceRemoval.user_id == User.id),
        exists().where(RoomRemoved.room_id == room.id, RoomRemoved.user_id == User.id),
    )
    fine = list(
        await db.scalars(
            select(User.id).where(User.id.in_(to), ~kept_apart(me.id, User.id), ~apart, ~gone)
        )
    )
    if not room.porch and await _is_host(db, room.id, me.id):
        await door.let(db, room.id, fine)  # a host asked them in: no knocking
    knows = set(
        await db.scalars(
            select(Update.user_id).where(
                Update.user_id.in_(fine),
                Update.kind == "room_invite",
                Update.data["room"].astext == str(room.id),
                Update.data["by"].astext == str(me.id),
            )
        )
    ) | set(await db.scalars(select(RoomMember.user_id).where(RoomMember.room_id == room.id)))
    now = _now()
    later = room.starts_at if room.starts_at and room.starts_at > now else None
    for person in fine:
        if person in knows:
            continue
        updates.tell(
            db,
            person,
            "room_invite",
            who=me.display_name,
            by=str(me.id),
            room=str(room.id),
            title=room.title,
            starts_at=later.isoformat() if later else None,
        )
        push.later(
            db,
            person,
            "room_invite",
            room.id,
            f"{me.display_name} invited you to {room.title}",
            now,
        )
    await db.commit()


async def from_outside(db: AsyncSession, user_id: uuid.UUID, room_id: uuid.UUID) -> OutsideOut:
    """A room in a space they aren't in yet, for someone who came with its link. What it's about stays inside a
    private space; a private room says nothing here (its link has the code)."""
    apart = or_(
        exists().where(RoomHost.room_id == Room.id, kept_apart(user_id, RoomHost.user_id)),
        exists().where(RoomRemoved.room_id == Room.id, RoomRemoved.user_id == user_id),
    )
    row = (
        await db.execute(
            select(Room, Space)
            .join(Space, Space.id == Room.space_id)
            .where(Room.id == room_id, Room.code.is_(None), Space.status == "open", ~apart)
        )
    ).first()
    if row is None or _closing_since(row[0], _now()) is not None:
        raise not_found("That room is not there any more.")
    room, space = row
    return OutsideOut(
        title="" if space.private else room.title,
        space_id=space.slug,
        starts_at=room.starts_at if room.starts_at and room.starts_at > _now() else None,
    )
