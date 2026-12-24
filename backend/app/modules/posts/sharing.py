"""Sharing a post outside Niamind: its link and picture, stopping, and the public page's post."""

import uuid

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.errors import forbidden
from app.modules.accounts.models import User
from app.modules.posts.common import _lets_share, _outs, _own, _page_up, _visible_post
from app.modules.posts.models import Post, PostShare
from app.modules.posts.schemas import (
    ShareIn,
    ShareOut,
)
from app.modules.spaces.models import Space
from app.modules.spaces.service import is_member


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
    if post is None or post.private or post.held or post.removed_at is not None:
        return None
    space = await db.get(Space, post.space_id)
    author = await db.get(User, post.author_id)
    if (
        space is None
        or space.status != "open"
        or space.private
        or author is None
        or author.status != "active"
    ):
        return None
    if not await is_member(db, space.id, post.author_id):
        return None
    lets = (await _lets_share(db, {post.author_id})).get(post.author_id, False)
    count = await db.scalar(select(func.count()).where(PostShare.post_id == post_id)) or 0
    if not _page_up(post, lets, count):
        return None
    return post, space, author.display_name if post.share_named else None
