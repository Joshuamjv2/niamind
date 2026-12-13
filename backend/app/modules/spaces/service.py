"""Spaces: who is in which, joining and leaving, and starting new ones that open at enough members."""

import re
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import and_, delete, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.errors import AppError, conflict, not_found
from app.modules.posts.models import Post
from app.modules.rooms.models import Room
from app.modules.spaces.models import Space, SpaceMember
from app.modules.spaces.schemas import CreateSpaceIn, SpaceOut


def slugify(title: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return s[:40].strip("-")


async def get_by_slug(db: AsyncSession, slug: str) -> Space:
    space = await db.scalar(select(Space).where(Space.slug == slug))
    if space is None:
        raise not_found("We could not find that space.")
    return space


async def is_member(db: AsyncSession, space_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    return bool(
        await db.scalar(
            select(exists().where(SpaceMember.space_id == space_id, SpaceMember.user_id == user_id))
        )
    )


async def member_ids_open(db: AsyncSession, user_id: uuid.UUID) -> list[uuid.UUID]:
    """The open spaces this person is in (what their feed reads from)."""
    rows = await db.scalars(
        select(Space.id)
        .join(SpaceMember, SpaceMember.space_id == Space.id)
        .where(SpaceMember.user_id == user_id, Space.status == "open")
    )
    return list(rows)


async def _members(db: AsyncSession, space_id: uuid.UUID) -> int:
    return int(
        await db.scalar(
            select(func.count()).select_from(SpaceMember).where(SpaceMember.space_id == space_id)
        )
        or 0
    )


async def _out(db: AsyncSession, spaces: list[Space], user_id: uuid.UUID) -> list[SpaceOut]:
    if not spaces:
        return []
    ids = [s.id for s in spaces]
    mine = set(
        await db.scalars(
            select(SpaceMember.space_id).where(
                SpaceMember.user_id == user_id, SpaceMember.space_id.in_(ids)
            )
        )
    )
    counts = dict(
        (
            await db.execute(
                select(SpaceMember.space_id, func.count())
                .where(SpaceMember.space_id.in_(ids))
                .group_by(SpaceMember.space_id)
            )
        ).all()
    )
    now = datetime.now(UTC)
    # live: a room is on right now; fresh: someone else posted in the last day
    live = set(
        await db.scalars(
            select(Room.space_id).where(
                Room.space_id.in_(ids),
                Room.closing_at.is_(None),
                or_(Room.starts_at.is_(None), Room.starts_at <= now),
            )
        )
    )
    fresh = set(
        await db.scalars(
            select(Post.space_id).where(
                Post.space_id.in_(ids),
                Post.author_id != user_id,
                Post.private.is_(False),
                Post.created_at > now - timedelta(days=1),
            )
        )
    )
    minimum = get_settings().space_min_members
    out = []
    for s in spaces:
        forming = s.status == "forming"
        out.append(
            SpaceOut(
                id=s.slug,
                title=s.title,
                initial=s.initial,
                colour=s.colour,
                about=s.about,
                status="forming" if forming else "open",
                joined=s.id in mine,
                mine=s.created_by == user_id,
                members=counts.get(s.id, 0) if forming else None,
                min_members=minimum if forming else None,
                live=s.id in live,
                fresh=s.id in fresh,
            )
        )
    return out


async def list_spaces(db: AsyncSession, user_id: uuid.UUID, *, joined: bool) -> list[SpaceOut]:
    q = select(Space).where(Space.status == "open")
    if joined:
        q = q.join(
            SpaceMember, and_(SpaceMember.space_id == Space.id, SpaceMember.user_id == user_id)
        )
    rows = await db.scalars(q.order_by(Space.sort_order, Space.title))
    return await _out(db, list(rows), user_id)


async def discover(db: AsyncSession, user_id: uuid.UUID, q: str) -> list[SpaceOut]:
    """Spaces you could join, and forming ones you are waiting on. Yours first."""
    in_it = exists().where(SpaceMember.space_id == Space.id, SpaceMember.user_id == user_id)
    query = select(Space).where(or_(Space.status == "forming", ~in_it))
    t = q.strip()
    if t:
        like = f"%{t.replace('%', '').replace('_', '')}%"
        query = query.where(or_(Space.title.ilike(like), Space.about.ilike(like)))
    rows = list(await db.scalars(query.order_by(Space.title).limit(100)))
    out = await _out(db, rows, user_id)
    out.sort(key=lambda s: (not s.mine, not s.joined, s.title.lower()))
    return out


async def join(db: AsyncSession, user_id: uuid.UUID, slug: str) -> str:
    settings = get_settings()
    space = await get_by_slug(db, slug)
    if await is_member(db, space.id, user_id):
        return space.status
    if space.status == "open" and len(await member_ids_open(db, user_id)) >= settings.space_cap:
        raise conflict(
            "space_cap",
            f"You are in {settings.space_cap} spaces. Leave one first so each stays meaningful.",
        )
    db.add(SpaceMember(space_id=space.id, user_id=user_id))
    await db.flush()
    if space.status == "forming" and await _members(db, space.id) >= settings.space_min_members:
        space.status = "open"
        space.opened_at = func.now()
    await db.commit()
    return space.status


async def leave(db: AsyncSession, user_id: uuid.UUID, slug: str) -> None:
    space = await get_by_slug(db, slug)
    if space.status == "forming" and space.created_by == user_id:
        raise conflict("starter", "You started this space, so you stay while it forms.")
    await db.execute(
        delete(SpaceMember).where(SpaceMember.space_id == space.id, SpaceMember.user_id == user_id)
    )
    await db.commit()


async def create(db: AsyncSession, user_id: uuid.UUID, body: CreateSpaceIn) -> str:
    settings = get_settings()
    if len(body.title) < 3:
        raise AppError("title_short", "Give it a name of at least 3 letters.", 422)
    slug = slugify(body.title)
    if len(slug) < 2:
        raise AppError("title_short", "Give it a name with some letters or numbers in it.", 422)
    taken = await db.scalar(
        select(
            exists().where(or_(Space.slug == slug, func.lower(Space.title) == body.title.lower()))
        )
    )
    if taken:
        raise conflict("title_taken", "There is already a space with that name.")
    forming = await db.scalar(
        select(func.count())
        .select_from(Space)
        .where(Space.created_by == user_id, Space.status == "forming")
    )
    if (forming or 0) >= settings.space_forming_per_person:
        raise conflict(
            "too_many_forming", "Let one of your forming spaces open before starting another."
        )
    space = Space(
        slug=slug,
        title=body.title,
        initial=body.title[0].upper(),
        colour=body.colour,
        about=body.about,
        status="forming",
        created_by=user_id,
    )
    db.add(space)
    await db.flush()
    db.add(SpaceMember(space_id=space.id, user_id=user_id))
    await db.commit()
    return slug
