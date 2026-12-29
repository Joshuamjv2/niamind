"""Sending a post to a friend, inside Niamind.

- Only to people in your circle, and only a post you may share (its author can say no, like outside Niamind).
- Once per friend and post. No words of your own, just a ready line, so it never turns into messages.
- A friend who isn't in the post's space sees "Someone in <space>", unless the author sent it themselves or
  shows their name on its shared page.
- It follows the post: deleted, made private, taken down or no longer shareable, and it's gone for them too.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import Row, Select, delete, exists, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import forbidden, not_found
from app.modules.accounts.models import Profile, User
from app.modules.accounts.people import PersonOut, avatar_for, people_by_id
from app.modules.circle.service import friend_ids
from app.modules.posts.common import _outs, _visible_post
from app.modules.posts.models import Post, PostSend
from app.modules.posts.schemas import SendIn, SentOut, SentPostOut
from app.modules.push import service as push
from app.modules.safety.rules import kept_apart, reported_by
from app.modules.spaces.models import Space, SpaceMember
from app.modules.spaces.service import is_member
from app.modules.updates import service as updates

KEEP_FOR = timedelta(days=60)  # as long as the line under the bell


def _reaches(me: uuid.UUID) -> Select[PostSend, Post, Space]:
    """What was sent to this person and may still be shown to them."""
    author_in = exists().where(
        SpaceMember.space_id == Post.space_id, SpaceMember.user_id == Post.author_id
    )
    lets = exists().where(Profile.user_id == Post.author_id, Profile.posts_shareable)
    return (
        select(PostSend, Post, Space)
        .join(Post, Post.id == PostSend.post_id)
        .join(Space, Space.id == Post.space_id)
        .join(User, User.id == Post.author_id)
        .where(
            PostSend.to_id == me,
            Post.removed_at.is_(None),
            ~Post.private,
            ~Post.held,
            Space.status == "open",
            ~Space.private,
            User.status == "active",
            author_in,
            or_(PostSend.from_id == Post.author_id, Post.share_open & lets),
            ~kept_apart(me, PostSend.from_id),
            ~kept_apart(me, Post.author_id),
            ~reported_by(me, "post", Post.id),
        )
    )


async def send(
    db: AsyncSession, me: uuid.UUID, post_id: uuid.UUID, body: SendIn
) -> list[uuid.UUID]:
    """Returns who should hear about it. Someone it can't reach (a block we never mention) just isn't there."""
    post, _ = await _visible_post(db, me, post_id)
    if not (await _outs(db, [(post, "")], me))[0].can_share:
        raise forbidden("This post can't be sent.")
    to = set(body.to)
    if not to <= set(await friend_ids(db, me)):
        raise forbidden("You can send posts to people in your circle.")
    to.discard(post.author_id)  # it's their own post
    if not to:
        return []
    added = list(
        await db.scalars(
            insert(PostSend)
            .values(
                [{"post_id": post_id, "from_id": me, "to_id": t, "line": body.line} for t in to]
            )
            .on_conflict_do_nothing()
            .returning(PostSend.id)
        )
    )
    sender = await db.get(User, me)
    told: list[uuid.UUID] = []
    for t in to:
        row = (await db.execute(_reaches(t).where(PostSend.id.in_(added)))).first()
        if row is None:
            continue
        updates.tell(
            db,
            t,
            "post_sent",
            who=sender.display_name if sender else None,
            send=str(row[0].id),
            line=body.line,
        )
        push.later(
            db,
            t,
            "post_sent",
            row[0].id,
            sender.display_name if sender else "",
            datetime.now(UTC),
        )
        told.append(t)
    await db.commit()
    return told


async def sent_by_me(db: AsyncSession, me: uuid.UUID, post_id: uuid.UUID) -> list[uuid.UUID]:
    q = select(PostSend.to_id).where(PostSend.post_id == post_id, PostSend.from_id == me)
    return list(await db.scalars(q))


async def waiting(db: AsyncSession, me: uuid.UUID) -> list[SentOut]:
    """Posts friends sent you that you haven't opened yet, newest first."""
    q = (
        _reaches(me)
        .where(PostSend.opened_at.is_(None))
        .order_by(PostSend.created_at.desc())
        .limit(30)
    )
    rows = [s for s, _, _ in (await db.execute(q)).all()]
    people = await people_by_id(db, {s.from_id for s in rows})
    return [
        SentOut(id=s.id, sender=people[s.from_id], line=s.line, at=s.created_at)
        for s in rows
        if s.from_id in people
    ]


async def still_waiting(db: AsyncSession, me: uuid.UUID, send_id: uuid.UUID) -> bool:
    """They can still see it, and haven't yet."""
    row = (await db.execute(_reaches(me).where(PostSend.id == send_id))).first()
    return row is not None and row[0].opened_at is None


async def _one(db: AsyncSession, me: uuid.UUID, send_id: uuid.UUID) -> Row[PostSend, Post, Space]:
    row = (await db.execute(_reaches(me).where(PostSend.id == send_id))).first()
    if row is None:
        raise not_found("This post isn't here any more.")
    return row


async def open_sent(db: AsyncSession, me: uuid.UUID, send_id: uuid.UUID) -> SentPostOut:
    """One post a friend sent you. Outside its space you see what it says, not who wrote it."""
    s, post, space = await _one(db, me, send_id)
    out = (await _outs(db, [(post, space.slug)], me))[0]
    inside = await is_member(db, space.id, me)
    if not inside:
        named = post.share_named or s.from_id == post.author_id
        out = out.model_copy(
            update={
                "comment_count": 0,
                "can_share": False,
                **({} if named else {"author": _someone(space.title)}),
            }
        )
    people = await people_by_id(db, {s.from_id})
    return SentPostOut(
        id=s.id,
        sender=people[s.from_id],
        line=s.line,
        at=s.created_at,
        space_title=space.title,
        inside=inside,
        post=out,
    )


def _someone(space_title: str) -> PersonOut:
    return PersonOut(
        id="someone",
        name=f"Someone in {space_title}",
        handle="",
        avatar=avatar_for(uuid.UUID(int=0), None),
    )


async def mark_opened(db: AsyncSession, me: uuid.UUID, send_id: uuid.UUID) -> None:
    s = await db.get(PostSend, send_id)
    if s is not None and s.to_id == me and s.opened_at is None:
        s.opened_at = datetime.now(UTC)
        await db.commit()


async def sent_to(db: AsyncSession, me: uuid.UUID, post_id: uuid.UUID) -> Post | None:
    """The post, if a friend sent it to you (so you can report one from a space you aren't in)."""
    row = (await db.execute(_reaches(me).where(Post.id == post_id).limit(1))).first()
    return row[1] if row else None


async def forget(db: AsyncSession, post_id: uuid.UUID) -> None:
    """Before a post is deleted: the lines about it under friends' bells go too. The caller commits."""
    ids = await db.scalars(select(PostSend.id).where(PostSend.post_id == post_id))
    await updates.forget_sends(db, [str(i) for i in ids])


async def sweep_sends(db: AsyncSession) -> int:
    old = PostSend.created_at < datetime.now(UTC) - KEEP_FOR
    gone = await db.execute(delete(PostSend).where(old))
    await db.commit()
    return int(getattr(gone, "rowcount", 0) or 0)
