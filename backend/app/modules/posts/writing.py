"""Your own posts: making one, changing its switches (private, comments, sharing, pinned) and deleting it."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, forbidden
from app.modules.media import service as media
from app.modules.posts import sending
from app.modules.posts.common import PINS_MAX, _own, _voice_in
from app.modules.posts.models import Post
from app.modules.posts.schemas import (
    NewPostIn,
    PostSettingsIn,
)
from app.modules.spaces import gathering
from app.modules.spaces.service import get_by_slug, is_member
from app.modules.voice import service as voice


async def create(db: AsyncSession, user_id: uuid.UUID, body: NewPostIn) -> uuid.UUID:
    space = await get_by_slug(db, body.space_id)
    if space.status != "open" or not await is_member(db, space.id, user_id):
        raise forbidden("You can post in open spaces you are in.")
    gathering.check(space)
    post = Post(
        space_id=space.id,
        author_id=user_id,
        kind=body.kind,
        text=body.text,
        mood=body.mood,
        words=body.words.model_dump() if body.kind == "words" and body.words else None,
        list=body.list.model_dump() if body.kind == "list" and body.list else None,
        voice=await _voice_in(db, user_id, body.voice)
        if body.kind == "voice" and body.voice
        else None,
        comments_off=body.comments_off,
    )
    db.add(post)
    if body.photos:
        await db.flush()  # the post needs its id before photos can point at it
        await media.attach(db, user_id, body.photos, post.id)
    await db.commit()
    return post.id


async def update(
    db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID, body: PostSettingsIn
) -> None:
    """Your post's switches: private, comments off, others may share it."""
    post = await _own(db, user_id, post_id)
    if body.private is not None:
        post.private = body.private
    if body.comments_off is not None:
        post.comments_off = body.comments_off
    if body.share_open is not None:
        post.share_open = body.share_open
    if body.pinned is not None and body.pinned != (post.pinned_at is not None):
        if body.pinned:
            others = await db.scalar(
                select(func.count()).where(
                    Post.author_id == user_id, Post.pinned_at.is_not(None), Post.id != post_id
                )
            )
            if (others or 0) >= PINS_MAX:
                raise AppError(
                    "too_many_pins", f"You can pin {PINS_MAX} posts. Unpin one first.", 422
                )
        post.pinned_at = datetime.now(UTC) if body.pinned else None
    await db.commit()


async def remove_for_team(db: AsyncSession, post_id: uuid.UUID) -> None:
    """The team takes a reported post down: its photos and recording go too. The caller commits."""
    post = await db.get(Post, post_id)
    if post is None:
        return
    await media.purge_post_media(db, post_id)
    await voice.drop_for_post(db, post.voice)
    await sending.forget(db, post.id)
    await db.delete(post)


async def remove(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> None:
    await _own(db, user_id, post_id)
    await media.purge_post_media(db, post_id)
    post = await _own(db, user_id, post_id)
    await voice.drop_for_post(db, post.voice)
    await sending.forget(db, post.id)
    await db.delete(post)
    await db.commit()
