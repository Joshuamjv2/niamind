"""The album: photos on your profile that only your friends see.

Kept calm on purpose, like posts: a friend sees their own heart and never a total; the owner sees
who. No comments, no feed of album photos, nothing pushed to anyone.
"""

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.album.models import (
    AlbumCollection,
    AlbumCollectionPhoto,
    AlbumHeart,
    AlbumPhoto,
)
from app.modules.album.schemas import (
    AddIn,
    AlbumOut,
    AlbumPhotoOut,
    CollectionEditIn,
    CollectionIn,
    CollectionOut,
    EditIn,
)
from app.modules.circle.service import are_friends
from app.modules.limits import service as limits_service
from app.modules.media import service as media
from app.modules.media.models import Media, MediaStatus
from app.modules.safety.rules import apart_ids

COLLECTIONS_MAX = 20


def _check_day(d: date) -> None:
    today = datetime.now(UTC).date()
    if d > today + timedelta(days=1) or d.year < 1900:
        raise AppError("bad_date", "That date does not look right.", 422)


async def _photo(db: AsyncSession, owner: uuid.UUID, photo_id: uuid.UUID) -> AlbumPhoto:
    p = await db.get(AlbumPhoto, photo_id)
    if p is None or p.owner_id != owner:
        raise not_found("We could not find that photo.")
    return p


async def _set_collections(
    db: AsyncSession, owner: uuid.UUID, photo: AlbumPhoto, ids: list[uuid.UUID]
) -> None:
    """Put the photo in these collections; one going into a shared collection is shared with it."""
    photo_id = photo.id
    ids = list(dict.fromkeys(ids))
    if ids:
        found = {
            c.id: c
            for c in await db.scalars(
                select(AlbumCollection).where(
                    AlbumCollection.id.in_(ids), AlbumCollection.owner_id == owner
                )
            )
        }
        if len(found) != len(ids):
            raise not_found("We could not find that collection.")
        before = set(
            (
                await db.scalars(
                    select(AlbumCollectionPhoto.collection_id).where(
                        AlbumCollectionPhoto.photo_id == photo_id
                    )
                )
            ).all()
        )
        if any(found[c].shared for c in ids if c not in before):
            photo.private = False
    await db.execute(delete(AlbumCollectionPhoto).where(AlbumCollectionPhoto.photo_id == photo_id))
    for cid in ids:
        db.add(AlbumCollectionPhoto(collection_id=cid, photo_id=photo_id))


async def _outs(
    db: AsyncSession, viewer: uuid.UUID, owner: uuid.UUID, photos: list[AlbumPhoto]
) -> list[AlbumPhotoOut]:
    if not photos:
        return []
    ids = [p.id for p in photos]
    mine = viewer == owner
    pictures = {
        m.id: m
        for m in await db.scalars(select(Media).where(Media.id.in_([p.media_id for p in photos])))
    }
    in_sets: dict[uuid.UUID, list[uuid.UUID]] = {}
    for cid, pid in await db.execute(
        select(AlbumCollectionPhoto.collection_id, AlbumCollectionPhoto.photo_id).where(
            AlbumCollectionPhoto.photo_id.in_(ids)
        )
    ):
        in_sets.setdefault(pid, []).append(cid)
    my_hearts = set(
        (
            await db.scalars(
                select(AlbumHeart.photo_id).where(
                    AlbumHeart.photo_id.in_(ids), AlbumHeart.user_id == viewer
                )
            )
        ).all()
    )
    counts: dict[uuid.UUID, int] = {}
    if mine:
        rows = await db.execute(
            select(AlbumHeart.photo_id, func.count())
            .where(AlbumHeart.photo_id.in_(ids))
            .group_by(AlbumHeart.photo_id)
        )
        counts = dict(rows.all())
    out = []
    for p in photos:
        m = pictures.get(p.media_id)
        if m is None or m.status != MediaStatus.READY:
            continue
        n = counts.get(p.id, 0)
        out.append(
            AlbumPhotoOut(
                id=p.id,
                photo=media.to_out(m),
                words=p.words,
                private=p.private,
                taken_on=p.taken_on,
                collections=in_sets.get(p.id, []),
                pinned=p.pinned_at is not None,
                hearted=p.id in my_hearts,
                hearts=n if mine else None,
                new_hearts=max(0, n - p.seen_hearts) if mine else None,
            )
        )
    return out


def _now() -> datetime:
    return datetime.now(UTC)


def _coll(c: AlbumCollection) -> CollectionOut:
    return CollectionOut(id=c.id, name=c.name, shared=c.shared, pinned=c.pinned_at is not None)


async def album(db: AsyncSession, viewer: uuid.UUID, owner: uuid.UUID) -> AlbumOut:
    """Your own album, or a friend's (without the photos they keep just for themselves)."""
    people = await people_by_id(db, {owner})
    if owner not in people:
        raise not_found("We could not find that person.")
    mine = viewer == owner
    if not mine and not await are_friends(db, viewer, owner):
        raise AppError("not_friends", "Only friends see each other's albums.", 403)
    q = select(AlbumPhoto).where(AlbumPhoto.owner_id == owner)
    if not mine:
        q = q.where(AlbumPhoto.private.is_(False))
    rows = list(
        (await db.scalars(q.order_by(AlbumPhoto.taken_on.desc(), AlbumPhoto.id.desc()))).all()
    )
    photos = await _outs(db, viewer, owner, rows)
    sets = list(
        (
            await db.scalars(
                select(AlbumCollection)
                .where(AlbumCollection.owner_id == owner)
                .order_by(AlbumCollection.pinned_at.desc().nulls_last(), AlbumCollection.created_at)
            )
        ).all()
    )
    if not mine:  # a friend sees the collections that hold something they can see
        used = {cid for p in photos for cid in p.collections}
        sets = [c for c in sets if c.id in used]
    return AlbumOut(
        owner=people[owner],
        mine=mine,
        photos=photos,
        collections=[_coll(c) for c in sets],
        new_hearts=sum(p.new_hearts or 0 for p in photos) if mine else None,
    )


async def add(db: AsyncSession, owner: uuid.UUID, body: AddIn) -> AlbumPhotoOut:
    most = await limits_service.get(db, "album_photos")
    have = await db.scalar(
        select(func.count()).select_from(AlbumPhoto).where(AlbumPhoto.owner_id == owner)
    )
    if (have or 0) >= most:
        raise AppError(
            "album_full",
            f"Your album holds up to {most} photos. Remove some to add more.",
            422,
            {"limit": most},
        )
    if body.taken_on is not None:
        _check_day(body.taken_on)
    await media.attach(db, owner, [body.media_id], album=True, limit=1)
    p = AlbumPhoto(owner_id=owner, media_id=body.media_id, words=body.words, private=body.private)
    if body.taken_on is not None:
        p.taken_on = body.taken_on
    db.add(p)
    await db.flush()
    await _set_collections(db, owner, p, body.collections)
    await db.commit()
    await db.refresh(p)
    return (await _outs(db, owner, owner, [p]))[0]


async def edit(
    db: AsyncSession, owner: uuid.UUID, photo_id: uuid.UUID, body: EditIn
) -> AlbumPhotoOut:
    p = await _photo(db, owner, photo_id)
    if body.words is not None:
        p.words = body.words
    if body.private is not None:
        p.private = body.private
    if body.taken_on is not None:
        _check_day(body.taken_on)
        p.taken_on = body.taken_on
    if body.collections is not None:
        await _set_collections(db, owner, p, body.collections)
    if body.pinned is not None:
        p.pinned_at = (p.pinned_at or _now()) if body.pinned else None
    await db.commit()
    return (await _outs(db, owner, owner, [p]))[0]


async def remove(db: AsyncSession, owner: uuid.UUID, photo_id: uuid.UUID) -> None:
    """Delete the photo for good: its files, then (through the picture) its row, hearts and places."""
    p = await _photo(db, owner, photo_id)
    m = await db.get(Media, p.media_id)
    if m is not None:
        await media.purge_rows(db, [m])
    await db.execute(delete(AlbumPhoto).where(AlbumPhoto.id == photo_id))
    await db.commit()


async def set_heart(
    db: AsyncSession, viewer: uuid.UUID, photo_id: uuid.UUID, on: bool
) -> uuid.UUID:
    """A friend's heart, or taking it back. Returns the owner, for the live nudge."""
    p = await db.get(AlbumPhoto, photo_id)
    if p is None or p.private or not await are_friends(db, viewer, p.owner_id):
        raise not_found("We could not find that photo.")
    have = await db.get(AlbumHeart, (photo_id, viewer))
    if on and have is None:
        db.add(AlbumHeart(photo_id=photo_id, user_id=viewer))
    elif not on and have is not None:
        await db.delete(have)
    await db.commit()
    return p.owner_id


async def hearters(db: AsyncSession, owner: uuid.UUID, photo_id: uuid.UUID) -> list[PersonOut]:
    """Who hearted this photo, newest first. Its owner only; looking marks them seen."""
    p = await _photo(db, owner, photo_id)
    rows = list(
        (
            await db.execute(
                select(AlbumHeart.user_id)
                .where(AlbumHeart.photo_id == photo_id)
                .order_by(AlbumHeart.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    p.seen_hearts = len(rows)
    await db.commit()
    people = await people_by_id(db, set(rows) - await apart_ids(db, owner))
    return [people[u] for u in rows if u in people]


async def add_collection(db: AsyncSession, owner: uuid.UUID, body: CollectionIn) -> CollectionOut:
    have = await db.scalar(
        select(func.count()).select_from(AlbumCollection).where(AlbumCollection.owner_id == owner)
    )
    if (have or 0) >= COLLECTIONS_MAX:
        raise AppError("too_many_collections", f"Up to {COLLECTIONS_MAX} collections.", 422)
    c = AlbumCollection(owner_id=owner, name=body.name)
    db.add(c)
    await db.commit()
    return CollectionOut(id=c.id, name=c.name)


async def _collection(db: AsyncSession, owner: uuid.UUID, cid: uuid.UUID) -> AlbumCollection:
    c = await db.get(AlbumCollection, cid)
    if c is None or c.owner_id != owner:
        raise not_found("We could not find that collection.")
    return c


async def edit_collection(
    db: AsyncSession, owner: uuid.UUID, cid: uuid.UUID, body: CollectionEditIn
) -> CollectionOut:
    """Rename it, or share it with friends (all its photos) or keep it just for you (all its photos)."""
    c = await _collection(db, owner, cid)
    if body.name is not None:
        c.name = body.name
    if body.pinned is not None:
        c.pinned_at = (c.pinned_at or _now()) if body.pinned else None
    if body.shared is not None:
        c.shared = body.shared
        inside = select(AlbumCollectionPhoto.photo_id).where(
            AlbumCollectionPhoto.collection_id == cid
        )
        await db.execute(
            update(AlbumPhoto)
            .where(AlbumPhoto.id.in_(inside), AlbumPhoto.owner_id == owner)
            .values(private=not body.shared)
        )
    await db.commit()
    return _coll(c)


async def remove_collection(db: AsyncSession, owner: uuid.UUID, cid: uuid.UUID) -> None:
    """The collection goes; its photos stay in the album."""
    c = await _collection(db, owner, cid)
    await db.delete(c)
    await db.commit()
