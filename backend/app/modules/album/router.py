import uuid

from fastapi import APIRouter, Response

from app import live
from app.modules.accounts.deps import CurrentUser, Session
from app.modules.album import service
from app.modules.album.schemas import (
    AddIn,
    AlbumOut,
    AlbumPhotoOut,
    CollectionEditIn,
    CollectionIn,
    CollectionOut,
    EditIn,
    HeartersOut,
)

router = APIRouter(prefix="/v1", tags=["album"])
NO_CONTENT = Response(status_code=204)


async def _changed(owner: uuid.UUID) -> None:
    """The owner's other phones and tabs fetch their album again."""
    await live.user_changed(owner, "album")


@router.get("/album", response_model=AlbumOut)
async def mine(db: Session, user: CurrentUser) -> AlbumOut:
    return await service.album(db, user.id, user.id)


@router.get("/people/{person_id}/album", response_model=AlbumOut)
async def theirs(person_id: uuid.UUID, db: Session, user: CurrentUser) -> AlbumOut:
    """A friend's album. `not_friends` (403) for anyone else."""
    return await service.album(db, user.id, person_id)


@router.post("/album", response_model=AlbumPhotoOut, status_code=201)
async def add(body: AddIn, db: Session, user: CurrentUser) -> AlbumPhotoOut:
    """Put an uploaded, ready photo in your album. `album_full`, `media_not_ready`, `media_in_use`."""
    out = await service.add(db, user.id, body)
    await _changed(user.id)
    return out


@router.patch("/album/{photo_id}", response_model=AlbumPhotoOut)
async def edit(photo_id: uuid.UUID, body: EditIn, db: Session, user: CurrentUser) -> AlbumPhotoOut:
    out = await service.edit(db, user.id, photo_id, body)
    await _changed(user.id)
    return out


@router.delete("/album/{photo_id}", status_code=204)
async def remove(photo_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.remove(db, user.id, photo_id)
    await _changed(user.id)
    return NO_CONTENT


@router.put("/album/{photo_id}/heart", status_code=204)
async def heart(photo_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await _changed(await service.set_heart(db, user.id, photo_id, True))
    return NO_CONTENT


@router.delete("/album/{photo_id}/heart", status_code=204)
async def unheart(photo_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await _changed(await service.set_heart(db, user.id, photo_id, False))
    return NO_CONTENT


@router.get("/album/{photo_id}/hearts", response_model=HeartersOut)
async def hearters(photo_id: uuid.UUID, db: Session, user: CurrentUser) -> HeartersOut:
    """Who hearted it (owner only). Marks them seen."""
    return HeartersOut(people=await service.hearters(db, user.id, photo_id))


@router.post("/album/collections", response_model=CollectionOut, status_code=201)
async def add_collection(body: CollectionIn, db: Session, user: CurrentUser) -> CollectionOut:
    out = await service.add_collection(db, user.id, body)
    await _changed(user.id)
    return out


@router.patch("/album/collections/{collection_id}", response_model=CollectionOut)
async def edit_collection(
    collection_id: uuid.UUID, body: CollectionEditIn, db: Session, user: CurrentUser
) -> CollectionOut:
    """Rename it, and/or share it: `shared` true shares every photo in it with friends (and any added
    later); false keeps every photo in it just for you."""
    out = await service.edit_collection(db, user.id, collection_id, body)
    await _changed(user.id)
    return out


@router.delete("/album/collections/{collection_id}", status_code=204)
async def remove_collection(collection_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.remove_collection(db, user.id, collection_id)
    await _changed(user.id)
    return NO_CONTENT
