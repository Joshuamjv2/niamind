import asyncio
import logging
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import BackgroundTasks
from redis.asyncio import Redis
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import SessionLocal
from app.errors import AppError, conflict, not_found
from app.modules.accounts.deps import ClientInfo
from app.modules.limits import service as limits_service
from app.modules.media import processing
from app.modules.media.models import Media, MediaKind, MediaStatus
from app.modules.media.schemas import (
    CompleteIn,
    LimitsOut,
    MediaOut,
    UploadOut,
    UploadRequest,
    UploadTarget,
    VariantOut,
)
from app.modules.media.storage import Storage, get_storage
from app.security import ratelimit

log = logging.getLogger(__name__)

CONTENT_TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/heic": "heic",
    "image/heif": "heif",
}
MAX_PROCESSING_ATTEMPTS = 3
_gate: asyncio.Semaphore | None = None


def _processing_gate() -> asyncio.Semaphore:
    global _gate
    if _gate is None:
        _gate = asyncio.Semaphore(max(1, get_settings().media_processing_concurrency))
    return _gate


def _require_storage() -> Storage:
    storage = get_storage()
    if storage is None:
        raise AppError("media_unavailable", "Photo uploads are switched off right now.", 503)
    return storage


def _public_keys(m: Media) -> list[str]:
    keys = [f"photos/{m.public_token}/{v['width']}.webp" for v in m.variants]
    keys += [f"photos/{m.public_token}/{v['width']}.avif" for v in m.variants if v.get("avif")]
    return keys


async def keys_for_post(db: AsyncSession, post_id: uuid.UUID) -> list[str]:
    rows = await db.scalars(select(Media).where(Media.post_id == post_id))
    return [k for m in rows for k in _public_keys(m)]


def to_out(m: Media, storage: Storage | None = None) -> MediaOut:
    storage = storage or get_storage()
    variants = []
    if storage is not None and m.status == MediaStatus.READY:
        variants = [
            VariantOut(
                width=v["width"],
                height=v["height"],
                url=storage.public_url(f"photos/{m.public_token}/{v['width']}.webp"),
                avif=storage.public_url(f"photos/{m.public_token}/{v['width']}.avif")
                if v.get("avif")
                else None,
            )
            for v in m.variants
        ]
    return MediaOut(
        id=m.id,
        kind=m.kind,
        status=m.status,
        alt_text=m.alt_text,
        width=m.width,
        height=m.height,
        placeholder=m.placeholder,
        variants=variants,
        failure_code=m.failure_code,
    )


async def limits(db: AsyncSession) -> LimitsOut:
    s = get_settings()
    values = await limits_service.all_values(db)
    return LimitsOut(
        content_types=sorted(CONTENT_TYPES),
        max_bytes=s.media_max_bytes,
        daily_uploads=values["daily_uploads"],
        max_per_post=values["per_post"],
        space_photos=values["space_photos"],
        sizes=list(processing.SIZES),
    )


async def _owned(db: AsyncSession, owner_id: uuid.UUID, media_id: uuid.UUID) -> Media:
    m = await db.get(Media, media_id)
    if m is None or m.owner_id != owner_id:
        raise not_found("We could not find that photo.")
    return m


async def request_upload(
    db: AsyncSession,
    redis: Redis,
    owner_id: uuid.UUID,
    body: UploadRequest,
    client: ClientInfo,
) -> UploadOut:
    s = get_settings()
    storage = _require_storage()
    if body.kind == MediaKind.VIDEO.value:
        raise AppError(
            "video_not_supported", "Video is not available yet. Photos only for now.", 422
        )
    if body.content_type.lower() not in CONTENT_TYPES:
        raise AppError("unsupported_type", "Please use a JPEG, PNG, WebP or HEIC photo.", 422)
    if body.size_bytes > s.media_max_bytes:
        raise AppError(
            "file_too_large",
            f"That photo is too big. The limit is {s.media_max_bytes // (1024 * 1024)} MB.",
            422,
            {"max_bytes": s.media_max_bytes},
        )
    await ratelimit.enforce(redis, f"rl:media:ip:{client.ip}", s.uploads_per_ip_per_hour, 3600)

    day_ago = datetime.now(UTC) - timedelta(hours=24)
    today = await db.scalar(
        select(func.count())
        .select_from(Media)
        .where(Media.owner_id == owner_id, Media.created_at > day_ago)
    )
    daily = await limits_service.get(db, "daily_uploads")
    if (today or 0) >= daily:
        raise AppError(
            "daily_upload_limit",
            "That is plenty of photos for today. Please try again tomorrow.",
            429,
            {"limit": daily},
        )
    pending = await db.scalar(
        select(func.count())
        .select_from(Media)
        .where(Media.owner_id == owner_id, Media.status == MediaStatus.PENDING)
    )
    if (pending or 0) >= s.media_max_pending:
        raise AppError(
            "too_many_pending", "Please finish the photos you started before adding more.", 429
        )

    media_id = uuid.uuid4()
    ext = CONTENT_TYPES[body.content_type.lower()]
    m = Media(
        id=media_id,
        owner_id=owner_id,
        kind=MediaKind.PHOTO.value,
        status=MediaStatus.PENDING.value,
        declared_type=body.content_type.lower(),
        declared_bytes=body.size_bytes,
        incoming_key=f"incoming/{owner_id}/{media_id}.{ext}",
        public_token=secrets.token_urlsafe(16),
    )
    db.add(m)
    await db.commit()
    signed = storage.signed_upload(
        m.incoming_key, m.declared_type, m.declared_bytes, s.media_upload_url_seconds
    )
    return UploadOut(
        id=m.id,
        upload=UploadTarget(url=signed.url, headers=signed.headers, expires_in=signed.expires_in),
        max_bytes=s.media_max_bytes,
    )


async def complete_upload(
    db: AsyncSession,
    owner_id: uuid.UUID,
    media_id: uuid.UUID,
    body: CompleteIn,
    background: BackgroundTasks,
) -> MediaOut:
    storage = _require_storage()
    m = await _owned(db, owner_id, media_id)
    if m.status != MediaStatus.PENDING:
        return to_out(m, storage)  # asking twice is harmless
    info = await storage.head_incoming(m.incoming_key)
    if info is None:
        raise conflict("upload_missing", "We did not receive the photo. Please try again.")
    if info.size != m.declared_bytes or info.size > get_settings().media_max_bytes:
        await storage.delete_incoming(m.incoming_key)
        await db.delete(m)
        await db.commit()
        raise AppError(
            "upload_mismatch", "The photo did not upload correctly. Please try again.", 422
        )
    m.status = MediaStatus.PROCESSING.value
    m.alt_text = body.alt_text.strip() if body.alt_text and body.alt_text.strip() else None
    m.updated_at = datetime.now(UTC)
    await db.commit()
    background.add_task(process_media, m.id)
    return to_out(m, storage)


async def process_media(media_id: uuid.UUID, storage: Storage | None = None) -> None:
    """Read the raw upload, publish safe copies, delete the raw file. Never raises."""
    storage = storage or get_storage()
    if storage is None:
        return
    s = get_settings()
    async with SessionLocal() as db:
        m = await db.get(Media, media_id)
        if m is None or m.status != MediaStatus.PROCESSING:
            return
        m.attempts += 1
        await db.commit()
        try:
            async with _processing_gate():
                raw = await storage.read_incoming(m.incoming_key, s.media_max_bytes)
                result = await asyncio.to_thread(
                    processing.process_image,
                    raw,
                    max_pixels=s.media_max_pixels,
                    quality=s.media_webp_quality,
                    avif_quality=s.media_avif_quality,
                )
            for v in result.variants:
                await storage.write_public(
                    f"photos/{m.public_token}/{v.width}.webp", v.data, "image/webp"
                )
                if v.avif is not None:
                    await storage.write_public(
                        f"photos/{m.public_token}/{v.width}.avif", v.avif, "image/avif"
                    )
        except processing.ImageRejected as e:
            await _fail(db, storage, m, e.code)
            return
        except Exception:
            log.exception("processing photo %s failed (attempt %s)", media_id, m.attempts)
            if m.attempts >= MAX_PROCESSING_ATTEMPTS:
                await _fail(db, storage, m, "processing_failed")
            return  # stays "processing"; the sweeper tries again
        m.status = MediaStatus.READY.value
        m.width, m.height, m.placeholder = result.width, result.height, result.placeholder
        m.variants = [
            {
                "width": v.width,
                "height": v.height,
                "bytes": len(v.data),
                **({"avif": len(v.avif)} if v.avif is not None else {}),
            }
            for v in result.variants
        ]
        m.ready_at = m.updated_at = datetime.now(UTC)
        await db.commit()
        await storage.delete_incoming(m.incoming_key)


async def _fail(db: AsyncSession, storage: Storage, m: Media, code: str) -> None:
    m.status = MediaStatus.FAILED.value
    m.failure_code = code
    m.updated_at = datetime.now(UTC)
    await db.commit()
    try:
        await storage.delete_incoming(m.incoming_key)
    except Exception:
        log.exception("could not remove raw upload %s", m.incoming_key)


async def get_media(db: AsyncSession, owner_id: uuid.UUID, media_id: uuid.UUID) -> MediaOut:
    return to_out(await _owned(db, owner_id, media_id))


async def describe(
    db: AsyncSession, owner_id: uuid.UUID, media_id: uuid.UUID, alt_text: str | None
) -> MediaOut:
    """Set or clear what a photo shows, read aloud to people who can't see it. Its owner only."""
    m = await _owned(db, owner_id, media_id)
    m.alt_text = alt_text.strip() if alt_text and alt_text.strip() else None
    await db.commit()
    return to_out(m)


async def purge(db: AsyncSession, storage: Storage, media: list[Media]) -> None:
    """Delete the files, then the rows. Posts and account deletion call this (never just delete rows)."""
    keys: list[str] = []
    for m in media:
        keys += _public_keys(m)
        await storage.delete_incoming(m.incoming_key)
    if keys:
        await storage.delete_public(keys)
    ids = [m.id for m in media]
    if ids:
        await db.execute(delete(Media).where(Media.id.in_(ids)))
        await db.commit()


async def purge_user_media(db: AsyncSession, storage: Storage, owner_id: uuid.UUID) -> int:
    rows = list((await db.scalars(select(Media).where(Media.owner_id == owner_id))).all())
    await purge(db, storage, rows)
    return len(rows)


async def delete_media(db: AsyncSession, owner_id: uuid.UUID, media_id: uuid.UUID) -> None:
    storage = _require_storage()
    m = await _owned(db, owner_id, media_id)
    if m.attached_at is not None:
        raise conflict("media_in_use", "Remove the photo from its post first.")
    await purge(db, storage, [m])


async def attach(
    db: AsyncSession,
    owner_id: uuid.UUID,
    ids: list[uuid.UUID],
    post_id: uuid.UUID | None = None,
    space_id: uuid.UUID | None = None,
    *,
    gallery: bool = False,
    album: bool = False,
    emoji: bool = False,
    limit: int | None = None,
) -> list[Media]:
    """For the posts module: check the photos are the author's, ready and unused, then mark them used.

    The caller commits together with the post.
    """
    most = limit if limit is not None else await limits_service.get(db, "per_post")
    if len(set(ids)) != len(ids) or len(ids) > most:
        raise AppError("too_many_photos", f"Up to {most} photos, please.", 422)
    rows = list(
        (
            await db.scalars(
                select(Media).where(Media.id.in_(ids), Media.owner_id == owner_id).with_for_update()
            )
        ).all()
    )
    if len(rows) != len(ids):
        raise not_found("We could not find one of those photos.")
    for m in rows:
        if m.status != MediaStatus.READY:
            raise AppError("media_not_ready", "A photo is still being prepared. One moment.", 409)
        if m.attached_at is not None:
            raise conflict("media_in_use", "One of those photos is already in a post.")
    now = datetime.now(UTC)
    order = {i: n for n, i in enumerate(ids)}
    for m in rows:
        m.attached_at = now
        m.post_id = post_id
        m.space_id = space_id
        m.space_gallery = gallery
        m.in_album = album
        m.in_emoji = emoji
        m.position = order[m.id]
    return sorted(rows, key=lambda m: order[m.id])


async def for_posts(db: AsyncSession, post_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[MediaOut]]:
    """The ready photos of these posts, in the order the author chose."""
    if not post_ids:
        return {}
    storage = get_storage()
    rows = await db.scalars(
        select(Media)
        .where(Media.post_id.in_(post_ids), Media.status == MediaStatus.READY)
        .order_by(Media.post_id, Media.position)
    )
    out: dict[uuid.UUID, list[MediaOut]] = {}
    for m in rows:
        assert m.post_id is not None
        out.setdefault(m.post_id, []).append(to_out(m, storage))
    return out


async def covers(
    db: AsyncSession, space_ids: list[uuid.UUID], *, picture: bool = False
) -> dict[uuid.UUID, MediaOut]:
    """Each space's cover photo, if it has one; or the photo that stands for it in lists."""
    if not space_ids:
        return {}
    storage = get_storage()
    rows = await db.scalars(
        select(Media).where(
            Media.space_id.in_(space_ids),
            Media.space_picture if picture else Media.space_cover,
            Media.status == MediaStatus.READY,
        )
    )
    return {m.space_id: to_out(m, storage) for m in rows if m.space_id is not None}


async def galleries(
    db: AsyncSession, space_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[MediaOut]]:
    """Each space's photos, in the order chosen."""
    if not space_ids:
        return {}
    storage = get_storage()
    rows = await db.scalars(
        select(Media)
        .where(
            Media.space_id.in_(space_ids),
            Media.space_gallery.is_(True),
            Media.status == MediaStatus.READY,
        )
        .order_by(Media.space_id, Media.position)
    )
    out: dict[uuid.UUID, list[MediaOut]] = {}
    for m in rows:
        assert m.space_id is not None
        out.setdefault(m.space_id, []).append(to_out(m, storage))
    return out


async def set_space_photos(
    db: AsyncSession, user_id: uuid.UUID, space_id: uuid.UUID, now: dict[str, uuid.UUID | None]
) -> list[Media]:
    """Its `cover` and its `picture` in lists, whichever are given; None: none. One it already has can be used for
    the other too. Returns the ones used for neither any more, for purging after the commit."""
    own = Media.space_id == space_id, Media.space_gallery.is_(False)
    for what, mid in now.items():
        have = {m.id: m for m in await db.scalars(select(Media).where(*own))}
        if mid is not None and mid not in have:
            (have[mid],) = await attach(db, user_id, [mid], space_id=space_id)
        for m in have.values():
            setattr(m, f"space_{what}", m.id == mid)
        await db.flush()
    left = select(Media).where(*own, ~Media.space_cover, ~Media.space_picture)
    return list(await db.scalars(left))


async def set_gallery(
    db: AsyncSession, user_id: uuid.UUID, space_id: uuid.UUID, ids: list[uuid.UUID], most: int
) -> list[Media]:
    """Make a space's photos exactly `ids`, in that order. Photos already in the gallery stay (whoever
    added them); new ones must be this person's own uploads. Returns the photos that were dropped, for
    purging after the commit."""
    if len(set(ids)) != len(ids) or len(ids) > most:
        raise AppError("too_many_photos", f"A space can have up to {most} photos.", 422)
    current = list(
        (
            await db.scalars(
                select(Media).where(Media.space_id == space_id, Media.space_gallery.is_(True))
            )
        ).all()
    )
    have = {m.id: m for m in current}
    new = [i for i in ids if i not in have]
    added = (
        await attach(db, user_id, new, space_id=space_id, gallery=True, limit=most) if new else []
    )
    by_id = {**have, **{m.id: m for m in added}}
    for n, i in enumerate(ids):
        by_id[i].position = n
    keep = set(ids)
    return [m for m in current if m.id not in keep]


async def purge_space_media(db: AsyncSession, space_id: uuid.UUID) -> None:
    """Delete a space's photos (files and rows)."""
    rows = list((await db.scalars(select(Media).where(Media.space_id == space_id))).all())
    await purge_rows(db, rows)


async def purge_rows(db: AsyncSession, rows: list[Media]) -> None:
    """Delete these photos' files and rows (after the change that dropped them is committed)."""
    storage = get_storage()
    if rows and storage is not None:
        await purge(db, storage, rows)


async def purge_post_media(db: AsyncSession, post_id: uuid.UUID) -> None:
    """Delete a post's photos (files and rows). Call before deleting the post."""
    rows = list((await db.scalars(select(Media).where(Media.post_id == post_id))).all())
    storage = get_storage()
    if rows and storage is not None:
        await purge(db, storage, rows)


async def sweep(db: AsyncSession, storage: Storage | None = None) -> dict[str, Any]:
    """Housekeeping, run by the worker every few minutes. Safe to run twice at once."""
    storage = storage or get_storage()
    if storage is None:
        return {}
    s = get_settings()
    now = datetime.now(UTC)
    out = {"abandoned": 0, "unused": 0, "orphaned": 0, "failed": 0, "retried": 0, "gave_up": 0}

    async def rows(where: Any) -> list[Media]:
        return list((await db.scalars(select(Media).where(where).limit(200))).all())

    stale = await rows(
        (Media.status == MediaStatus.PENDING)
        & (Media.created_at < now - timedelta(minutes=s.media_pending_ttl_minutes))
    )
    await purge(db, storage, stale)
    out["abandoned"] = len(stale)

    unused = await rows(
        (Media.status == MediaStatus.READY)
        & Media.attached_at.is_(None)
        & (Media.ready_at < now - timedelta(hours=s.media_unattached_ttl_hours))
    )
    await purge(db, storage, unused)
    out["unused"] = len(unused)

    # used in a post or as a space's cover, and that post or space has since gone
    orphaned = await rows(
        Media.attached_at.is_not(None)
        & Media.post_id.is_(None)
        & Media.space_id.is_(None)
        & Media.in_album.is_(False)
        & Media.in_emoji.is_(False)
    )
    await purge(db, storage, orphaned)
    out["orphaned"] = len(orphaned)

    failed = await rows(
        (Media.status == MediaStatus.FAILED) & (Media.updated_at < now - timedelta(hours=24))
    )
    await purge(db, storage, failed)
    out["failed"] = len(failed)

    stuck = await rows(
        (Media.status == MediaStatus.PROCESSING) & (Media.updated_at < now - timedelta(minutes=10))
    )
    for m in stuck:
        if m.attempts >= MAX_PROCESSING_ATTEMPTS:
            await _fail(db, storage, m, "processing_failed")
            out["gave_up"] += 1
        else:
            await db.execute(update(Media).where(Media.id == m.id).values(updated_at=now))
            await db.commit()
            await process_media(m.id, storage)
            out["retried"] += 1
    return out
