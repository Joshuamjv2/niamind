"""Topics: one list the team keeps. Spaces say what they're about (public); people say what they're interested
in (private, only used to order what they see)."""

import re
import uuid

from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.ids import uuid7
from app.modules.topics.models import SpaceTopic, Topic, UserInterest

SPACE_MAX = 3
INTERESTS_MAX = 20


class TopicOut(BaseModel):
    id: str  # its slug
    name: str


class AdminTopicOut(TopicOut):
    hidden: bool
    position: int
    spaces: int  # how many spaces are about it


async def offered(db: AsyncSession) -> list[TopicOut]:
    rows = await db.scalars(select(Topic).where(~Topic.hidden).order_by(Topic.position, Topic.name))
    return [TopicOut(id=t.slug, name=t.name) for t in rows]


async def _ids(db: AsyncSession, slugs: list[str], most: int) -> list[uuid.UUID]:
    """Topic ids for these slugs (each once); unknown or hidden ones are refused."""
    wanted = list(dict.fromkeys(slugs))
    if len(wanted) > most:
        raise AppError("too_many_topics", f"Pick up to {most}.", 422)
    if not wanted:
        return []
    found = dict(
        (
            await db.execute(
                select(Topic.slug, Topic.id).where(Topic.slug.in_(wanted), ~Topic.hidden)
            )
        )
        .tuples()
        .all()
    )
    if len(found) != len(wanted):
        raise AppError("unknown_topic", "One of those topics isn’t offered.", 422)
    return [found[s] for s in wanted]


async def for_spaces(db: AsyncSession, space_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[str]]:
    """Each space's topics (slugs), in the list's order. Hidden topics still show on spaces that have them."""
    if not space_ids:
        return {}
    rows = await db.execute(
        select(SpaceTopic.space_id, Topic.slug)
        .join(Topic, Topic.id == SpaceTopic.topic_id)
        .where(SpaceTopic.space_id.in_(space_ids))
        .order_by(Topic.position)
    )
    out: dict[uuid.UUID, list[str]] = {}
    for space_id, slug in rows.tuples():
        out.setdefault(space_id, []).append(slug)
    return out


async def names(db: AsyncSession, slugs: list[str]) -> list[str]:
    """Topic names for slugs, in the list's order (for the public page)."""
    if not slugs:
        return []
    rows = await db.scalars(
        select(Topic.name).where(Topic.slug.in_(slugs)).order_by(Topic.position)
    )
    return list(rows)


async def set_for_space(db: AsyncSession, space_id: uuid.UUID, slugs: list[str]) -> None:
    """Replace a space's topics (up to three). The caller commits."""
    ids = await _ids(db, slugs, SPACE_MAX)
    await db.execute(delete(SpaceTopic).where(SpaceTopic.space_id == space_id))
    for t in ids:
        db.add(SpaceTopic(space_id=space_id, topic_id=t))


async def interests(db: AsyncSession, user_id: uuid.UUID) -> list[str]:
    rows = await db.scalars(
        select(Topic.slug)
        .join(UserInterest, UserInterest.topic_id == Topic.id)
        .where(UserInterest.user_id == user_id)
        .order_by(Topic.position)
    )
    return list(rows)


async def set_interests(db: AsyncSession, user_id: uuid.UUID, slugs: list[str]) -> list[str]:
    ids = await _ids(db, slugs, INTERESTS_MAX)
    await db.execute(delete(UserInterest).where(UserInterest.user_id == user_id))
    for t in ids:
        db.add(UserInterest(user_id=user_id, topic_id=t))
    await db.commit()
    return await interests(db, user_id)


async def interest_ids(db: AsyncSession, user_id: uuid.UUID) -> set[uuid.UUID]:
    return set(
        await db.scalars(select(UserInterest.topic_id).where(UserInterest.user_id == user_id))
    )


async def overlap(
    db: AsyncSession, user_id: uuid.UUID, space_ids: list[uuid.UUID]
) -> dict[uuid.UUID, int]:
    """How many of your interests each space is about (0 if none, or you picked none)."""
    if not space_ids:
        return {}
    mine = select(UserInterest.topic_id).where(UserInterest.user_id == user_id)
    rows = await db.execute(
        select(SpaceTopic.space_id, func.count())
        .where(SpaceTopic.space_id.in_(space_ids), SpaceTopic.topic_id.in_(mine))
        .group_by(SpaceTopic.space_id)
    )
    return {s: int(n) for s, n in rows.tuples()}


# the team keeps the list


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40]


async def admin_list(db: AsyncSession) -> list[AdminTopicOut]:
    counts = dict(
        (await db.execute(select(SpaceTopic.topic_id, func.count()).group_by(SpaceTopic.topic_id)))
        .tuples()
        .all()
    )
    rows = await db.scalars(select(Topic).order_by(Topic.position, Topic.name))
    return [
        AdminTopicOut(
            id=t.slug, name=t.name, hidden=t.hidden, position=t.position, spaces=counts.get(t.id, 0)
        )
        for t in rows
    ]


async def add(db: AsyncSession, name: str) -> str:
    slug = _slug(name)
    if len(slug) < 2:
        raise AppError("name_short", "Give it a name with some letters in it.", 422)
    clash = await db.scalar(
        select(func.count())
        .select_from(Topic)
        .where((Topic.slug == slug) | (func.lower(Topic.name) == name.lower()))
    )
    if clash:
        raise AppError("topic_taken", "There is already a topic like that.", 409)
    last = await db.scalar(select(func.max(Topic.position))) or 0
    db.add(Topic(id=uuid7(), slug=slug, name=name, position=last + 1))
    await db.commit()
    return slug


async def edit(
    db: AsyncSession,
    slug: str,
    name: str | None = None,
    hidden: bool | None = None,
    position: int | None = None,
) -> None:
    """Rename (its slug stays, so nothing that uses it breaks), hide or show, or move it in the list."""
    t = await db.scalar(select(Topic).where(Topic.slug == slug))
    if t is None:
        raise not_found("We could not find that topic.")
    if name is not None:
        t.name = name
    if hidden is not None:
        t.hidden = hidden
    if position is not None:
        t.position = position
    await db.commit()
