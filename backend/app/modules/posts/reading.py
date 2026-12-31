"""Seeing posts and reacting to them: the feed, one post, search, hearts and keeping."""

import uuid
from typing import Any

from sqlalchemy import Text, cast, delete, or_, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.posts.common import FEED_LIMIT, _outs, _visible, _visible_post
from app.modules.posts.models import Post, PostHeart, PostKeep
from app.modules.posts.schemas import (
    PostOut,
)
from app.modules.spaces.models import Space
from app.search import forgive, indexed


async def feed(
    db: AsyncSession,
    user_id: uuid.UUID,
    space: str | None,
    muted: list[str],
    before: uuid.UUID | None = None,
    author: uuid.UUID | None = None,
) -> list[PostOut]:
    q = _visible(user_id).where(~Post.private)
    if author is not None:  # one person's posts, from the spaces you are in too
        q = q.where(Post.author_id == author)
    if before is not None:
        # older than that post: by time, then id for posts made in the same instant
        at = await db.scalar(select(Post.created_at).where(Post.id == before))
        if at is None:
            return []
        q = q.where(tuple_(Post.created_at, Post.id) < tuple_(at, before))
    if space:
        q = q.where(Space.slug == space)
    elif muted:
        q = q.where(Space.slug.not_in(muted))
    pinned: list[Any] = []
    if author is not None:  # a profile: its pinned posts first (on the first page), then the rest
        q = q.where(Post.pinned_at.is_(None))
        if before is None:
            pq = _visible(user_id).where(
                ~Post.private, Post.author_id == author, Post.pinned_at.is_not(None)
            )
            if space:
                pq = pq.where(Space.slug == space)
            pinned = list((await db.execute(pq.order_by(Post.pinned_at.desc()))).all())
    rows = (
        await db.execute(q.order_by(Post.created_at.desc(), Post.id.desc()).limit(FEED_LIMIT))
    ).all()
    return await _outs(db, [*pinned, *list(rows)], user_id)


async def get(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> PostOut:
    return (await _outs(db, [await _visible_post(db, user_id, post_id)], user_id))[0]


async def set_heart(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID, on: bool) -> None:
    await _visible_post(db, user_id, post_id)
    if on:
        await db.execute(
            insert(PostHeart).values(post_id=post_id, user_id=user_id).on_conflict_do_nothing()
        )
    else:
        await db.execute(
            delete(PostHeart).where(PostHeart.post_id == post_id, PostHeart.user_id == user_id)
        )
    await db.commit()


FEW = 1000


async def search(db: AsyncSession, user_id: uuid.UUID, q: str) -> list[PostOut]:
    """Posts you can already see whose words match (spelling forgiven), newest first. Nothing new becomes
    visible by searching."""
    t = q.strip()
    if len(t) < 2:
        return []
    await forgive(db)
    says = or_(indexed(t, Post.text), Post.list.is_not(None) & indexed(t, cast(Post.list, Text)))
    # a rare word: the index finds the few posts with it. A common one: walking back from the newest is quicker
    few = list(await db.scalars(select(Post.id).where(says).limit(FEW + 1)))
    if not few:
        return []
    rows = await db.execute(
        _visible(user_id)
        .where(~Post.private, Post.id.in_(few) if len(few) <= FEW else says)
        .order_by(Post.created_at.desc(), Post.id.desc())
        .limit(20)
    )
    return await _outs(db, list(rows), user_id)


async def set_keep(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID, on: bool) -> None:
    if on:
        await _visible_post(db, user_id, post_id)
        await db.execute(
            insert(PostKeep).values(post_id=post_id, user_id=user_id).on_conflict_do_nothing()
        )
    else:  # letting go always works, even of a post you can no longer see
        await db.execute(
            delete(PostKeep).where(PostKeep.post_id == post_id, PostKeep.user_id == user_id)
        )
    await db.commit()


async def kept(db: AsyncSession, user_id: uuid.UUID) -> list[PostOut]:
    """Your kept posts, newest kept first. Ones you can no longer see (its writer left, you left the space)
    stay kept but don't show, and come back if things change."""
    q = (
        _visible(user_id)
        .join(PostKeep, (PostKeep.post_id == Post.id) & (PostKeep.user_id == user_id))
        .order_by(PostKeep.created_at.desc())
        .limit(200)
    )
    return await _outs(db, list(await db.execute(q)), user_id)
