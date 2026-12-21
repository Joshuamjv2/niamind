"""Posts, private hearts and comments. One visibility rule: yours, or not private and in an open space you are in.

Hearts are private: a person sees only their own heart on others' posts, and the author alone sees the count and who.
Every heart keeps who and when, which is what a later recommendation ranking (across and within spaces) will read;
`feed()` is the one place that ordering would change.
"""

import uuid
from collections.abc import Sequence
from typing import Any

from sqlalchemy import Select, delete, exists, func, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.errors import AppError, forbidden, not_found
from app.modules.accounts.models import Profile, User
from app.modules.accounts.people import PersonOut, avatar_for, people_by_id
from app.modules.media import service as media
from app.modules.posts.models import Comment, CommentHeart, Post, PostHeart, PostKeep, PostShare
from app.modules.posts.schemas import (
    CommentIn,
    CommentOut,
    ListBody,
    MyPostOut,
    NewPostIn,
    PostOut,
    PostSettingsIn,
    ShareIn,
    ShareOut,
    VoiceRef,
    WordsStyle,
)
from app.modules.safety.rules import apart_ids, kept_apart, reported_by
from app.modules.spaces.models import Space, SpaceMember
from app.modules.spaces.service import get_by_slug, is_member
from app.modules.voice import service as voice
from app.search import matches

FEED_LIMIT = 50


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
                .where(Comment.post_id.in_(ids), ~Comment.held)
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
                Space.id.in_({p.space_id for p, _ in rows}), Space.status == "open"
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
    rows = (
        await db.execute(q.order_by(Post.created_at.desc(), Post.id.desc()).limit(FEED_LIMIT))
    ).all()
    return await _outs(db, list(rows), user_id)


async def _visible_post(
    db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID
) -> tuple[Post, str]:
    row = (await db.execute(_visible(user_id).where(Post.id == post_id))).first()
    if row is None:
        raise not_found("We could not find that post.")
    return row


async def get(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> PostOut:
    return (await _outs(db, [await _visible_post(db, user_id, post_id)], user_id))[0]


def _voice_out(v: dict[str, Any]) -> VoiceRef:
    return VoiceRef(ref=v["ref"], secs=v["secs"], url=voice.url(v.get("key", "")))


async def _voice_in(db: AsyncSession, user_id: uuid.UUID, v: VoiceRef) -> dict[str, Any]:
    """Only an uploaded recording can be posted: one kept on the phone would be silent for everyone else."""
    if not v.ref.startswith("media:"):
        raise AppError("voice_missing", "That recording isn't uploaded yet. Try again.", 422)
    return await voice.claim(db, user_id, v.ref)


async def create(db: AsyncSession, user_id: uuid.UUID, body: NewPostIn) -> uuid.UUID:
    space = await get_by_slug(db, body.space_id)
    if space.status != "open" or not await is_member(db, space.id, user_id):
        raise forbidden("You can post in open spaces you are in.")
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


async def search(db: AsyncSession, user_id: uuid.UUID, q: str) -> list[PostOut]:
    """Posts you can already see whose words match (spelling forgiven), newest first. Nothing new becomes
    visible by searching."""
    t = q.strip()
    if len(t) < 2:
        return []
    rows = (
        await db.execute(
            _visible(user_id)
            .where(~Post.private, matches(t, Post.text))
            .order_by(Post.created_at.desc(), Post.id.desc())
            .limit(20)
        )
    ).tuples()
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
    return await _outs(db, list((await db.execute(q)).tuples()), user_id)


async def comments(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> list[CommentOut]:
    post, _ = await _visible_post(db, user_id, post_id)
    rows = list(
        await db.scalars(
            select(Comment)
            .where(
                Comment.post_id == post_id,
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
    if c is None:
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
        if parent is None or parent.post_id != post_id or parent.parent_id is not None:
            raise AppError("bad_parent", "You can reply to a comment on this post.", 422)
    c = Comment(post_id=post_id, author_id=user_id, parent_id=body.parent, text=body.text)
    db.add(c)
    await db.commit()
    return c.id


async def _own(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> Post:
    post = await db.get(Post, post_id)
    if post is None or post.author_id != user_id:
        raise not_found("We could not find that post.")
    return post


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
                .where(Comment.post_id.in_(post_ids), Comment.author_id != Post.author_id)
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
                .where(Post.author_id == user_id)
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
    await db.commit()


async def remove_comment(db: AsyncSession, user_id: uuid.UUID, comment_id: uuid.UUID) -> uuid.UUID:
    """Take a comment down (with its replies): the one who wrote it, or the post's author. Nobody is told."""
    c = await db.get(Comment, comment_id)
    if c is None:
        raise not_found("We could not find that comment.")
    post = await db.get(Post, c.post_id)
    if post is None or user_id not in (c.author_id, post.author_id):
        raise not_found("We could not find that comment.")
    await db.delete(c)
    await db.commit()
    return post.id


def share_links(post_id: uuid.UUID) -> ShareOut:
    s = get_settings()
    return ShareOut(
        url=f"{s.site_url}/posts/{post_id}",
        image=f"{s.public_api_url}/p/posts/{post_id}/image.png",
    )


async def share(
    db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID, body: ShareIn
) -> ShareOut:
    """Share a post outside Niamind: anyone who can see it, unless its author said no. Its page goes up.

    The page says "From someone in <space>" unless the author, sharing their own post, chose to show their name.
    """
    post, _ = await _visible_post(db, user_id, post_id)
    out = (await _outs(db, [(post, "")], user_id))[0]
    if not out.can_share:
        raise forbidden("This post can't be shared outside Niamind.")
    if post.author_id == user_id:
        post.author_shared = True
        if body.named is not None:
            post.share_named = body.named
    else:
        await db.execute(
            insert(PostShare).values(post_id=post_id, user_id=user_id).on_conflict_do_nothing()
        )
    await db.commit()
    return share_links(post_id)


async def stop_sharing(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> None:
    """The author takes the shared page down, whoever shared it, and others can't share it again."""
    post = await _own(db, user_id, post_id)
    post.author_shared = False
    post.share_open = False
    await db.commit()


async def public_post(
    db: AsyncSession, post_id: uuid.UUID
) -> tuple[Post, Space, str | None] | None:
    """A post as its shared page shows it, with the space and the author's name if they chose to show it.

    Only while it's up: shared, not private, its space open, its author still in it and still allowing it.
    """
    post = await db.get(Post, post_id)
    if post is None or post.private or post.held:
        return None
    space = await db.get(Space, post.space_id)
    author = await db.get(User, post.author_id)
    if space is None or space.status != "open" or author is None or author.status != "active":
        return None
    if not await is_member(db, space.id, post.author_id):
        return None
    lets = (await _lets_share(db, {post.author_id})).get(post.author_id, False)
    count = await db.scalar(select(func.count()).where(PostShare.post_id == post_id)) or 0
    if not _page_up(post, lets, count):
        return None
    return post, space, author.display_name if post.share_named else None


async def remove_for_team(db: AsyncSession, post_id: uuid.UUID) -> None:
    """The team takes a reported post down: its photos and recording go too. The caller commits."""
    post = await db.get(Post, post_id)
    if post is None:
        return
    await media.purge_post_media(db, post_id)
    await voice.drop_for_post(db, post.voice)
    await db.delete(post)


async def remove(db: AsyncSession, user_id: uuid.UUID, post_id: uuid.UUID) -> None:
    await _own(db, user_id, post_id)
    await media.purge_post_media(db, post_id)
    post = await _own(db, user_id, post_id)
    await voice.drop_for_post(db, post.voice)
    await db.delete(post)
    await db.commit()
