"""What every part of posts shares: who may see which post, and how a post is shown."""

import uuid
from collections.abc import Sequence
from typing import Any

from sqlalchemy import Select, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.modules.accounts.models import Profile
from app.modules.accounts.people import PersonOut, avatar_for, people_by_id
from app.modules.media import service as media
from app.modules.posts.models import Comment, Post, PostHeart, PostKeep, PostShare
from app.modules.posts.schemas import (
    ListBody,
    PostOut,
    VoiceRef,
    WordsStyle,
)
from app.modules.safety.rules import kept_apart, reported_by
from app.modules.spaces.models import Space, SpaceMember
from app.modules.voice import service as voice

FEED_LIMIT = 50


PINS_MAX = 2  # posts pinned to the top of a profile


def _visible(user_id: uuid.UUID) -> Select[Post, str]:
    """Posts this person may see, with their space's slug. Someone who leaves a space takes their posts in it
    out of sight (not deleted: they come back if they rejoin), so a space only shows the people still in it.
    Never anyone you blocked or who blocked you, nothing you reported, and nothing held for the team."""
    member = exists().where(SpaceMember.space_id == Post.space_id, SpaceMember.user_id == user_id)
    author_in = exists().where(
        SpaceMember.space_id == Post.space_id, SpaceMember.user_id == Post.author_id
    )
    return (
        select(Post, Space.slug)
        .join(Space, Space.id == Post.space_id)
        .where(Post.removed_at.is_(None))
        .where(
            (Post.author_id == user_id)
            | (
                ~Post.private
                & (Space.status == "open")
                & member
                & author_in
                & ~Post.held
                & ~kept_apart(user_id, Post.author_id)
                & ~reported_by(user_id, "post", Post.id)
            )
        )
    )


def _someone_who_left() -> PersonOut:
    """A comment stays where it was, so a conversation still reads; its writer's name goes with them."""
    return PersonOut(
        id="left", name="Someone who left", handle="", avatar=avatar_for(uuid.UUID(int=0), None)
    )


async def _outs(
    db: AsyncSession, rows: Sequence[tuple[Post, str]], user_id: uuid.UUID
) -> list[PostOut]:
    if not rows:
        return []
    ids = [p.id for p, _ in rows]
    kept = set(
        await db.scalars(
            select(PostKeep.post_id).where(PostKeep.user_id == user_id, PostKeep.post_id.in_(ids))
        )
    )
    liked = set(
        await db.scalars(
            select(PostHeart.post_id).where(
                PostHeart.user_id == user_id, PostHeart.post_id.in_(ids)
            )
        )
    )
    counts = dict(
        (
            await db.execute(
                select(Comment.post_id, func.count())
                .where(Comment.post_id.in_(ids), ~Comment.held, Comment.removed_at.is_(None))
                .group_by(Comment.post_id)
            )
        ).all()
    )
    own = [p.id for p, _ in rows if p.author_id == user_id]
    hearts: dict[uuid.UUID, int] = {}
    if own:
        q = (
            select(PostHeart.post_id, func.count())
            .where(PostHeart.post_id.in_(own))
            .group_by(PostHeart.post_id)
        )
        hearts = dict((await db.execute(q)).all())
    people = await people_by_id(db, {p.author_id for p, _ in rows})
    photos = await media.for_posts(db, ids)
    open_spaces = set(
        await db.scalars(
            select(Space.id).where(
                Space.id.in_({p.space_id for p, _ in rows}),
                Space.status == "open",
                ~Space.private,  # what's said in a private space stays there
            )
        )
    )
    lets_share = await _lets_share(db, {p.author_id for p, _ in rows})
    shares: dict[uuid.UUID, int] = {}
    if own:
        q = (
            select(PostShare.post_id, func.count())
            .where(PostShare.post_id.in_(own))
            .group_by(PostShare.post_id)
        )
        shares = {k: int(v) for k, v in (await db.execute(q)).all()}

    def can_share(p: Post) -> bool:
        if p.private or p.held or p.space_id not in open_spaces:
            return False
        return p.author_id == user_id or (p.share_open and lets_share.get(p.author_id, False))

    return [
        PostOut(
            id=p.id,
            space_id=slug,
            author=people[p.author_id],
            kind=p.kind,
            text=p.text,
            words=WordsStyle(**p.words) if p.words else None,
            list=ListBody(**p.list) if p.list else None,
            voice=_voice_out(p.voice) if p.voice else None,
            photos=photos.get(p.id, []),
            mood=p.mood,
            mine=p.author_id == user_id,
            private=p.private if p.author_id == user_id else False,
            liked=p.id in liked,
            kept=p.id in kept,
            comment_count=counts.get(p.id, 0),
            like_count=hearts.get(p.id, 0) if p.author_id == user_id else None,
            comments_off=p.comments_off,
            pinned=p.pinned_at is not None,
            can_share=can_share(p),
            share_open=p.share_open if p.author_id == user_id else None,
            share_named=p.share_named if p.author_id == user_id else None,
            shared=_page_up(p, lets_share.get(p.author_id, False), shares.get(p.id, 0))
            if p.author_id == user_id
            else None,
            share_count=shares.get(p.id, 0) if p.author_id == user_id else None,
            created_at=p.created_at,
        )
        for p, slug in rows
    ]


async def _lets_share(db: AsyncSession, authors: set[uuid.UUID]) -> dict[uuid.UUID, bool]:
    """Whose posts others may share outside Niamind (their setting; each post can still say no)."""
    if not authors:
        return {}
    rows = await db.execute(
        select(Profile.user_id, Profile.posts_shareable).where(Profile.user_id.in_(authors))
    )
    return {u: bool(ok) for u, ok in rows.all()}


def _page_up(p: Post, author_lets: bool, share_count: int) -> bool:
    """A post's shared page is up once it was shared, while the author still allows it."""
    return p.author_shared or (p.share_open and author_lets and share_count > 0)


async def _visible_post(
    db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID
) -> tuple[Post, str]:
    row = (await db.execute(_visible(user_id).where(Post.id == post_id))).first()
    if row is None:
        raise not_found("We could not find that post.")
    return row


def _voice_out(v: dict[str, Any]) -> VoiceRef:
    return VoiceRef(ref=v["ref"], secs=v["secs"], url=voice.url(v.get("key", "")))


async def _voice_in(db: AsyncSession, user_id: uuid.UUID, v: VoiceRef) -> dict[str, Any]:
    """Only an uploaded recording can be posted: one kept on the phone would be silent for everyone else."""
    if not v.ref.startswith("media:"):
        raise AppError("voice_missing", "That recording isn't uploaded yet. Try again.", 422)
    return await voice.claim(db, user_id, v.ref)


async def _own(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> Post:
    post = await db.get(Post, post_id)
    if post is None or post.author_id != user_id or post.removed_at is not None:
        raise not_found("We could not find that post.")
    return post
