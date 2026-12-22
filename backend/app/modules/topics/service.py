"""Topics: one list the team keeps. Spaces say what they're about (public); people say what they're interested
in (private, only used to order what they see)."""

import re
import uuid
from collections import Counter
from difflib import SequenceMatcher

from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.ids import uuid7
from app.modules.accounts.models import User
from app.modules.teamlog import service as teamlog
from app.modules.topics.models import SpaceTopic, Topic, TopicSuggestion, UserInterest

SPACE_MAX = 3
INTERESTS_MAX = 20
OWN_MAX = 5  # words you write yourself, for an interest or a space


class TopicOut(BaseModel):
    id: str  # its slug
    name: str
    kind: str = "enjoy"  # its group: "enjoy" (things people like) or "life" (what's going on)


class InterestsOut(BaseModel):
    topics: list[str]  # slugs
    own: list[str]  # words you wrote yourself, waiting for the team to sort


class SuggestionOut(BaseModel):
    """Words people wrote themselves, grouped when they're spelled nearly the same."""

    key: str
    words: str  # the most common way it was written
    spellings: list[str]  # every way it was written (what merge and add take)
    people: int  # how many people have it as an interest
    spaces: int  # how many spaces said they're about it


class AdminTopicOut(TopicOut):
    hidden: bool
    position: int
    spaces: int  # how many spaces are about it


async def offered(db: AsyncSession) -> list[TopicOut]:
    rows = await db.scalars(select(Topic).where(~Topic.hidden).order_by(Topic.position, Topic.name))
    return [TopicOut(id=t.slug, name=t.name, kind=t.kind) for t in rows]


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


async def interests(db: AsyncSession, user_id: uuid.UUID) -> InterestsOut:
    rows = await db.scalars(
        select(Topic.slug)
        .join(UserInterest, UserInterest.topic_id == Topic.id)
        .where(UserInterest.user_id == user_id)
        .order_by(Topic.position)
    )
    own = await db.scalars(
        select(TopicSuggestion.words)
        .where(TopicSuggestion.user_id == user_id, TopicSuggestion.space_id.is_(None))
        .order_by(TopicSuggestion.created_at)
    )
    return InterestsOut(topics=list(rows), own=list(own))


async def set_interests(
    db: AsyncSession, user_id: uuid.UUID, slugs: list[str], own: list[str] | None = None
) -> InterestsOut:
    """Replace your interests. `own`: words you wrote yourself (left out: they stay as they are)."""
    ids = await _ids(db, slugs, INTERESTS_MAX)
    await db.execute(delete(UserInterest).where(UserInterest.user_id == user_id))
    for t in ids:
        db.add(UserInterest(user_id=user_id, topic_id=t))
    if own is not None:
        await db.execute(
            delete(TopicSuggestion).where(
                TopicSuggestion.user_id == user_id, TopicSuggestion.space_id.is_(None)
            )
        )
        await _suggest(db, user_id, None, own)
    await db.commit()
    return await interests(db, user_id)


# words people write themselves


def norm(words: str) -> str:
    """For grouping: lower case, letters and digits, no plural s ("Chess clubs" and "chess club" match)."""
    parts = re.sub(r"[^\w]+", " ", words.lower()).split()
    return " ".join(
        p[:-1] if len(p) > 3 and p.endswith("s") and not p.endswith("ss") else p for p in parts
    )


def tidy(words: str) -> str:
    return re.sub(r"\s+", " ", words).strip()[:40]


async def _suggest(
    db: AsyncSession, user_id: uuid.UUID, space_id: uuid.UUID | None, words: list[str]
) -> None:
    """Keep someone's own words (each once). Words that already name a topic just add that topic."""
    seen: set[str] = set()
    by_name: dict[str, uuid.UUID] = dict(
        (await db.execute(select(func.lower(Topic.name), Topic.id).where(~Topic.hidden)))
        .tuples()
        .all()
    )
    for w in words:
        w = tidy(w)
        n = norm(w)
        if len(w) < 2 or not n or n in seen:
            continue
        seen.add(n)
        known = by_name.get(w.lower())
        if known is not None:
            if space_id is None:
                await db.execute(
                    insert(UserInterest)
                    .values(user_id=user_id, topic_id=known)
                    .on_conflict_do_nothing()
                )
            continue
        db.add(TopicSuggestion(user_id=user_id, space_id=space_id, words=w, norm=n))


async def set_space_own(
    db: AsyncSession, user_id: uuid.UUID, space_id: uuid.UUID, words: list[str]
) -> None:
    """Replace the words a space's starter wrote about it. The caller commits."""
    await db.execute(delete(TopicSuggestion).where(TopicSuggestion.space_id == space_id))
    await _suggest(db, user_id, space_id, words)


async def space_own(db: AsyncSession, space_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[str]]:
    if not space_ids:
        return {}
    out: dict[uuid.UUID, list[str]] = {}
    rows = await db.execute(
        select(TopicSuggestion.space_id, TopicSuggestion.words)
        .where(TopicSuggestion.space_id.in_(space_ids))
        .order_by(TopicSuggestion.created_at)
    )
    for sid, w in rows.tuples():
        if sid is not None:
            out.setdefault(sid, []).append(w)
    return out


def _close(a: str, b: str) -> bool:
    """Nearly the same: one inside the other ("chess" / "chess club"), or a small spelling difference."""
    if a in b or b in a:
        return True
    return SequenceMatcher(None, a, b).ratio() >= 0.85


async def suggestions(db: AsyncSession) -> list[SuggestionOut]:
    """For the team: words people wrote, grouped, most people first."""
    rows = list(await db.scalars(select(TopicSuggestion).order_by(TopicSuggestion.created_at)))
    groups: list[list[TopicSuggestion]] = []
    for r in rows:
        for g in groups:
            if _close(g[0].norm, r.norm):
                g.append(r)
                break
        else:
            groups.append([r])
    out = []
    for g in groups:
        spelled = Counter(s.words for s in g)
        out.append(
            SuggestionOut(
                key=g[0].norm,
                words=spelled.most_common(1)[0][0],
                spellings=sorted({s.norm for s in g}),
                people=len({s.user_id for s in g if s.space_id is None}),
                spaces=len({s.space_id for s in g if s.space_id is not None}),
            )
        )
    out.sort(key=lambda s: (-(s.people + s.spaces), s.words.lower()))
    return out


async def merge(db: AsyncSession, spellings: list[str], slug: str) -> None:
    """These words mean this topic: the people get it as an interest, the spaces (up to three topics) too."""
    t = await db.scalar(select(Topic).where(Topic.slug == slug))
    if t is None:
        raise not_found("We could not find that topic.")
    rows = list(
        await db.scalars(select(TopicSuggestion).where(TopicSuggestion.norm.in_(spellings)))
    )
    if not rows:
        raise not_found("Those words aren't waiting any more.")
    for r in rows:
        if r.space_id is None:
            await db.execute(
                insert(UserInterest)
                .values(user_id=r.user_id, topic_id=t.id)
                .on_conflict_do_nothing()
            )
        else:
            have = await db.scalar(select(func.count()).where(SpaceTopic.space_id == r.space_id))
            if (have or 0) < SPACE_MAX:
                await db.execute(
                    insert(SpaceTopic)
                    .values(space_id=r.space_id, topic_id=t.id)
                    .on_conflict_do_nothing()
                )
        await db.delete(r)
    await db.commit()


async def dismiss(db: AsyncSession, spellings: list[str]) -> None:
    """Not a topic: the words go from the list (and from people's interests)."""
    await db.execute(delete(TopicSuggestion).where(TopicSuggestion.norm.in_(spellings)))
    await db.commit()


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
            id=t.slug,
            name=t.name,
            kind=t.kind,
            hidden=t.hidden,
            position=t.position,
            spaces=counts.get(t.id, 0),
        )
        for t in rows
    ]


async def add(db: AsyncSession, name: str, kind: str = "enjoy") -> str:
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
    db.add(Topic(id=uuid7(), slug=slug, name=name, position=last + 1, kind=kind))
    await db.commit()
    return slug


async def note_edit(
    db: AsyncSession, by: User, slug: str, name: str | None, hidden: bool | None
) -> None:
    """For the team's log, before the change is made. Moving one up or down isn't worth a line."""
    t = await db.scalar(select(Topic).where(Topic.slug == slug))
    if t is None:
        return
    if name is not None and name != t.name:
        teamlog.note(db, by, f"renamed the topic {teamlog.named(t.name)} to {teamlog.named(name)}")
    if hidden is not None and hidden != t.hidden:
        teamlog.note(
            db, by, f"{'hid' if hidden else 'brought back'} the topic {teamlog.named(t.name)}"
        )


async def edit(
    db: AsyncSession,
    slug: str,
    name: str | None = None,
    hidden: bool | None = None,
    position: int | None = None,
    kind: str | None = None,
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
    if kind is not None:
        t.kind = kind
    await db.commit()
