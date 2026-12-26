"""What the team can still look at after the room has closed, or whoever wrote it deleted it: our own copy of a
reported recording or picture, kept until 30 days after the team decided. Nothing else on Niamind is copied."""

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.emojis.models import Emoji
from app.modules.media.models import Media
from app.modules.media.storage import get_storage
from app.modules.posts.models import Post
from app.modules.rooms.models import RoomMessage
from app.modules.safety.models import Report
from app.modules.safety.schemas import PictureOut, SoundOut
from app.modules.voice import service as voice

log = logging.getLogger(__name__)
KEPT_FOR = timedelta(days=30)  # after the team decided
LIMIT = 20 * 1024 * 1024
WIDE_ENOUGH = 1200  # to see what a picture shows, without copying the biggest one
TYPES = {
    "m4a": "audio/mp4",
    "mp4": "audio/mp4",
    "mp3": "audio/mpeg",
    "ogg": "audio/ogg",
    "aac": "audio/aac",
    "webm": "audio/webm",
    "webp": "image/webp",
}
Copies = dict[
    str, Any
]  # {"sound": {key, secs}, "pictures": [{key, width, height}]}, either may be missing


def keys(copies: Copies | None) -> list[str]:
    if not copies:
        return []
    sound = [copies["sound"]["key"]] if copies.get("sound") else []
    return sound + [p["key"] for p in copies.get("pictures", [])]


async def _copy(key: str) -> str | None:
    storage = get_storage()
    if storage is None:
        return None
    ext = key.rsplit(".", 1)[-1]
    new = f"reported/{uuid.uuid4().hex}.{ext}"  # not a name anyone could guess
    try:
        data = await storage.read_public(key, LIMIT)
        await storage.write_public(new, data, TYPES.get(ext, "application/octet-stream"))
    except Exception:  # the report matters more than its copy
        log.exception("could not keep a copy of something reported")
        return None
    return new


async def _sound_of(db: AsyncSession, kind: str, target: uuid.UUID) -> dict[str, Any] | None:
    if kind == "message":
        return await db.scalar(select(RoomMessage.voice).where(RoomMessage.id == target))
    if kind == "post":
        return await db.scalar(select(Post.voice).where(Post.id == target))
    return None


async def _pictures_of(db: AsyncSession, kind: str, target: uuid.UUID) -> list[dict[str, Any]]:
    q = select(Media).order_by(Media.position, Media.created_at)
    if kind == "post":
        q = q.where(Media.post_id == target)
    elif kind == "emoji":
        q = q.where(Media.id == select(Emoji.media_id).where(Emoji.id == target).scalar_subquery())
    else:
        return []
    out = []
    for m in await db.scalars(q):
        sizes = sorted(m.variants, key=lambda v: int(v["width"]))
        if not sizes:
            continue
        v = next((v for v in sizes if v["width"] >= WIDE_ENOUGH), sizes[-1])
        key = f"photos/{m.public_token}/{v['width']}.webp"
        out.append({"key": key, "width": v["width"], "height": v["height"]})
    return out


async def keep(db: AsyncSession, kind: str, target: uuid.UUID) -> tuple[Copies | None, bool]:
    """The copies for a report, and whether they were made just now: one set, however many people report it."""
    had = await db.scalar(
        select(Report.copies)
        .where(
            Report.kind == kind,
            Report.target_id == target,
            Report.status == "open",
            Report.copies.is_not(None),
        )
        .limit(1)
    )
    if had:
        return dict(had), False
    out: Copies = {}
    said = await _sound_of(db, kind, target)
    if said and said.get("key") and (key := await _copy(said["key"])):
        out["sound"] = {"key": key, "secs": int(said.get("secs", 0))}
    shown = await _pictures_of(db, kind, target)
    made = await asyncio.gather(*(_copy(p["key"]) for p in shown))
    pictures = [{**p, "key": k} for p, k in zip(shown, made, strict=True) if k]
    if pictures:
        out["pictures"] = pictures
    return out or None, bool(out)


def shown(reports: list[Report]) -> tuple[SoundOut | None, list[PictureOut]]:
    copies = next((r.copies for r in reports if r.copies), None) or {}
    sound = copies.get("sound")
    return (
        SoundOut(secs=sound["secs"], url=voice.url(sound["key"])) if sound else None,
        [
            PictureOut(url=url, width=p["width"], height=p["height"])
            for p in copies.get("pictures", [])
            if (url := voice.url(p["key"]))
        ],
    )


async def _forget(db: AsyncSession, reports: list[Report]) -> int:
    """These reports let go of their copies; a file goes when no other report still needs it."""
    doomed = {k for r in reports for k in keys(r.copies)}
    if not doomed:
        return 0
    ids = [r.id for r in reports]
    others = await db.scalars(
        select(Report.copies).where(Report.copies.is_not(None), Report.id.not_in(ids))
    )
    needed = {k for c in others for k in keys(c)}
    await db.execute(update(Report).where(Report.id.in_(ids)).values(copies=None))
    await db.commit()
    await voice.forget(sorted(doomed - needed))
    return len(doomed - needed)


async def wipe(db: AsyncSession, kind: str, target: uuid.UUID) -> int:
    """Now, not in 30 days: nobody should be holding this. Commits."""
    q = select(Report).where(
        Report.kind == kind, Report.target_id == target, Report.copies.is_not(None)
    )
    return await _forget(db, list(await db.scalars(q)))


async def sweep(db: AsyncSession) -> int:
    """Copies whose report was decided more than KEPT_FOR ago."""
    old = select(Report).where(
        Report.copies.is_not(None),
        Report.status != "open",
        Report.handled_at < datetime.now(UTC) - KEPT_FOR,
    )
    return await _forget(db, list(await db.scalars(old)))
