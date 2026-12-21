"""Your posts on Home: each with who liked it and what's new on it since you looked."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.accounts.people import people_by_id
from app.modules.posts.common import _outs, _own
from app.modules.posts.models import Comment, Post, PostHeart
from app.modules.posts.schemas import (
    MyPostOut,
)
from app.modules.safety.rules import apart_ids
from app.modules.spaces.models import Space


async def _activity(
    db: AsyncSession, post_ids: list[uuid.UUID]
) -> tuple[dict[uuid.UUID, list[uuid.UUID]], dict[uuid.UUID, int]]:
    likers: dict[uuid.UUID, list[uuid.UUID]] = {i: [] for i in post_ids}
    for pid, uid in await db.execute(
        select(PostHeart.post_id, PostHeart.user_id)
        .where(PostHeart.post_id.in_(post_ids))
        .order_by(PostHeart.created_at)
    ):
        likers[pid].append(uid)
    others = dict(
        (
            await db.execute(
                select(Comment.post_id, func.count())
                .join(Post, Post.id == Comment.post_id)
                .where(
                    Comment.post_id.in_(post_ids),
                    Comment.author_id != Post.author_id,
                    Comment.removed_at.is_(None),
                )
                .group_by(Comment.post_id)
            )
        ).all()
    )
    return likers, others


async def my_posts(db: AsyncSession, user_id: uuid.UUID) -> list[MyPostOut]:
    rows = list(
        (
            await db.execute(
                select(Post, Space.slug)
                .join(Space, Space.id == Post.space_id)
                .where(Post.author_id == user_id, Post.removed_at.is_(None))
                .order_by(Post.created_at.desc())
                .limit(100)
            )
        ).all()
    )
    base = await _outs(db, rows, user_id)
    likers, others = await _activity(db, [p.id for p, _ in rows])
    apart = await apart_ids(db, user_id)
    likers = {k: [u for u in v if u not in apart] for k, v in likers.items()}
    people = await people_by_id(db, {u for ids in likers.values() for u in ids})
    out = []
    for (post, _), b in zip(rows, base, strict=True):
        ls = likers[post.id]
        out.append(
            MyPostOut(
                **b.model_dump(),
                likers=[people[u] for u in ls],
                new_likes=max(0, len(ls) - post.seen_likes),
                new_comments=max(0, others.get(post.id, 0) - post.seen_comments),
            )
        )
    return out


async def mark_seen(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> None:
    post = await _own(db, user_id, post_id)
    likers, others = await _activity(db, [post_id])
    post.seen_likes = len(likers[post_id])
    post.seen_comments = others.get(post_id, 0)
    await db.commit()
