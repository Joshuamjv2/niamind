"""Inviting friends to a space you're in: one quiet line under their bell, once. Nothing says who came or who didn't."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import forbidden
from app.modules.accounts.models import User
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.circle.service import friend_ids
from app.modules.push import service as push
from app.modules.safety.models import SpaceRemoval
from app.modules.safety.rules import kept_apart
from app.modules.spaces.models import SpaceMember
from app.modules.spaces.service import get_open, is_member
from app.modules.updates import service as updates
from app.modules.updates.models import Update


async def could(db: AsyncSession, me: User, slug: str) -> list[PersonOut]:
    """Your friends who aren't in it yet, by name. Everyone in a space can already see who's there."""
    space = await get_open(db, slug)
    if not await is_member(db, space.id, me.id):
        raise forbidden("Join this space first.")
    ids = set(await friend_ids(db, me.id))
    ids -= set(
        await db.scalars(
            select(SpaceMember.user_id).where(
                SpaceMember.space_id == space.id, SpaceMember.user_id.in_(ids)
            )
        )
    )
    return sorted((await people_by_id(db, ids)).values(), key=lambda p: p.name.lower())


async def invite(db: AsyncSession, me: User, slug: str, to: set[uuid.UUID]) -> None:
    """Friends already in it, taken out of it, or invited by you before just don't hear about it again."""
    space = await get_open(db, slug)
    if not await is_member(db, space.id, me.id):
        raise forbidden("Join this space first.")
    if not to <= set(await friend_ids(db, me.id)):
        raise forbidden("You can invite people in your circle.")
    fresh = await db.scalars(
        select(User.id).where(
            User.id.in_(to),
            ~kept_apart(me.id, User.id),
            ~exists().where(SpaceMember.space_id == space.id, SpaceMember.user_id == User.id),
            ~exists().where(SpaceRemoval.space_id == space.id, SpaceRemoval.user_id == User.id),
            ~exists().where(
                Update.user_id == User.id,
                Update.kind == "space_invite",
                Update.data["space"].astext == space.slug,
                Update.data["by"].astext == str(me.id),
            ),
        )
    )
    for person in list(fresh):
        updates.tell(
            db,
            person,
            "space_invite",
            who=me.display_name,
            by=str(me.id),
            space=space.slug,
            title=space.title,
        )
        push.later(
            db,
            person,
            "space_invite",
            space.id,
            f"{me.display_name} invited you to {space.title}",
            datetime.now(UTC),
        )
    await db.commit()
