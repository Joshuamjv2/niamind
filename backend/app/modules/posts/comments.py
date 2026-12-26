"""Comments and replies: reading them, adding one, hearts, and taking one down."""

import uuid

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, forbidden, not_found
from app.modules.accounts.people import people_by_id
from app.modules.posts.common import _someone_who_left, _visible_post
from app.modules.posts.models import Comment, CommentHeart, Post
from app.modules.posts.schemas import (
    CommentIn,
    CommentOut,
)
from app.modules.safety.rules import kept_apart, reported_by
from app.modules.spaces.models import SpaceMember


async def comments(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> list[CommentOut]:
    post, _ = await _visible_post(db, user_id, post_id)
    rows = list(
        await db.scalars(
            select(Comment)
            .where(
                Comment.post_id == post_id,
                Comment.removed_at.is_(None),
                # yours always; others' unless held, reported by you, or from someone kept apart from you
                (Comment.author_id == user_id)
                | (
                    ~Comment.held
                    & ~kept_apart(user_id, Comment.author_id)
                    & ~reported_by(user_id, "comment", Comment.id)
                ),
            )
            .order_by(Comment.created_at, Comment.id)
        )
    )
    # a reply under a comment you can't see goes with it
    shown = {c.id for c in rows}
    rows = [c for c in rows if c.parent_id is None or c.parent_id in shown]
    people = await people_by_id(db, {c.author_id for c in rows})
    still_in = set(
        await db.scalars(
            select(SpaceMember.user_id).where(
                SpaceMember.space_id == post.space_id,
                SpaceMember.user_id.in_({c.author_id for c in rows}),
            )
        )
    )
    ids = [c.id for c in rows]
    mine_liked: set[uuid.UUID] = set()
    counts: dict[uuid.UUID, int] = {}
    if ids:
        mine_liked = set(
            await db.scalars(
                select(CommentHeart.comment_id).where(
                    CommentHeart.user_id == user_id, CommentHeart.comment_id.in_(ids)
                )
            )
        )
        own = [c.id for c in rows if c.author_id == user_id]
        if own:
            q = (
                select(CommentHeart.comment_id, func.count())
                .where(CommentHeart.comment_id.in_(own))
                .group_by(CommentHeart.comment_id)
            )
            counts = {k: int(v) for k, v in (await db.execute(q)).all()}
    return [
        CommentOut(
            id=c.id,
            post_id=c.post_id,
            author=people[c.author_id]
            if c.author_id in still_in or c.author_id == user_id
            else _someone_who_left(),
            text=c.text,
            parent=c.parent_id,
            created_at=c.created_at,
            liked=c.id in mine_liked,
            like_count=counts.get(c.id, 0) if c.author_id == user_id else None,
        )
        for c in rows
    ]


async def set_comment_heart(
    db: AsyncSession, user_id: uuid.UUID, comment_id: uuid.UUID, on: bool
) -> None:
    c = await db.get(Comment, comment_id)
    if c is None or c.removed_at is not None:
        raise not_found("We could not find that comment.")
    await _visible_post(db, user_id, c.post_id)
    if on:
        await db.execute(
            insert(CommentHeart)
            .values(comment_id=comment_id, user_id=user_id)
            .on_conflict_do_nothing()
        )
    else:
        await db.execute(
            delete(CommentHeart).where(
                CommentHeart.comment_id == comment_id, CommentHeart.user_id == user_id
            )
        )
    await db.commit()


async def add_comment(
    db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID, body: CommentIn
) -> uuid.UUID:
    post, _ = await _visible_post(db, user_id, post_id)
    if post.comments_off:
        raise forbidden("Comments are off on this post.")
    if body.parent is not None:
        parent = await db.get(Comment, body.parent)
        if (
            parent is None
            or parent.removed_at is not None
            or parent.post_id != post_id
            or parent.parent_id is not None
        ):
            raise AppError("bad_parent", "You can reply to a comment on this post.", 422)
    c = Comment(post_id=post_id, author_id=user_id, parent_id=body.parent, text=body.text)
    db.add(c)
    await db.commit()
    return c.id


async def remove_comment(db: AsyncSession, user_id: uuid.UUID, comment_id: uuid.UUID) -> uuid.UUID:
    """Take a comment down (with its replies): the one who wrote it, or the post's author. Nobody is told."""
    c = await db.get(Comment, comment_id)
    if c is None or c.removed_at is not None:
        raise not_found("We could not find that comment.")
    post = await db.get(Post, c.post_id)
    if post is None or user_id not in (c.author_id, post.author_id):
        raise not_found("We could not find that comment.")
    await db.execute(delete(Comment).where(Comment.id == c.id))
    await db.commit()
    return post.id
