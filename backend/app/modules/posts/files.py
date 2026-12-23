"""The photos and recording of a post that was taken down: moved to the private place at once, so their
addresses stop opening, and moved back if the team puts the post back."""

import logging
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.media import service as media
from app.modules.media.storage import get_storage
from app.modules.posts.models import Post

log = logging.getLogger(__name__)


async def match(db: AsyncSession, post_id: uuid.UUID) -> bool:
    """Put the post's files where they belong: away while it is taken down, public otherwise.

    Safe to repeat. If the storage is unreachable nothing is lost: `sweep` tries again. Commits.
    """
    storage = get_storage()
    if storage is None or not storage.has_private_place():
        return False
    # the row stays locked while the files move, so taking down and putting back can't cross
    post = await db.scalar(
        select(Post)
        .where(Post.id == post_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    away = post is not None and post.removed_at is not None
    if post is None or post.files_away == away:
        await db.commit()
        return False
    keys = await media.keys_for_post(db, post_id)
    if (post.voice or {}).get("key"):
        keys.append((post.voice or {})["key"])
    try:
        await (storage.put_away(keys) if away else storage.bring_back(keys))
    except Exception:
        log.exception("could not move the files of post %s; trying again next round", post_id)
        await db.rollback()
        return False
    post.files_away = away
    await db.commit()
    return True


async def sweep(db: AsyncSession) -> int:
    """Posts whose files are still in the wrong place (the storage was unreachable at the time)."""
    ids = list(
        await db.scalars(
            select(Post.id).where(Post.files_away != Post.removed_at.is_not(None)).limit(500)
        )
    )
    return sum([await match(db, i) for i in ids])
