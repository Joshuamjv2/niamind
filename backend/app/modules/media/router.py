import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.config import get_settings
from app.errors import AppError
from app.modules.accounts.deps import Client, CurrentUser, Session
from app.modules.media import service
from app.modules.media.schemas import CompleteIn, LimitsOut, MediaOut, UploadOut, UploadRequest
from app.modules.media.storage import IMMUTABLE, LocalStorage, get_storage
from app.redis import Cache

router = APIRouter(prefix="/v1/media", tags=["media"])


@router.get("/limits", response_model=LimitsOut)
async def limits(_: CurrentUser, db: Session) -> LimitsOut:
    return await service.limits(db)


@router.post("/uploads", response_model=UploadOut, status_code=201)
async def request_upload(
    body: UploadRequest, user: CurrentUser, db: Session, redis: Cache, client: Client
) -> UploadOut:
    return await service.request_upload(db, redis, user.id, body, client)


@router.post("/{media_id}/complete", response_model=MediaOut, status_code=202)
async def complete(
    media_id: uuid.UUID,
    body: CompleteIn,
    background: BackgroundTasks,
    user: CurrentUser,
    db: Session,
) -> MediaOut:
    return await service.complete_upload(db, user.id, media_id, body, background)


@router.get("/{media_id}", response_model=MediaOut)
async def read(media_id: uuid.UUID, user: CurrentUser, db: Session) -> MediaOut:
    return await service.get_media(db, user.id, media_id)


@router.patch("/{media_id}", response_model=MediaOut)
async def describe(
    media_id: uuid.UUID, body: CompleteIn, user: CurrentUser, db: Session
) -> MediaOut:
    """Describe a photo for people who can't see it (send alt_text: null to clear it)."""
    return await service.describe(db, user.id, media_id, body.alt_text)


@router.delete("/{media_id}", status_code=204)
async def remove(media_id: uuid.UUID, user: CurrentUser, db: Session) -> Response:
    await service.delete_media(db, user.id, media_id)
    return Response(status_code=204)


# --- development only: stands in for the signed upload address of R2/S3 -------------------------

local = APIRouter(prefix="/v1/media", tags=["media (development)"], include_in_schema=False)


class _Ok(BaseModel):
    ok: bool = True


@local.put("/local-upload", response_model=_Ok)
async def local_upload(
    request: Request,
    key: Annotated[str, Query(max_length=300)],
    size: Annotated[int, Query(gt=0)],
    exp: int,
    sig: str,
) -> _Ok:
    storage = get_storage()
    if not isinstance(storage, LocalStorage):
        raise AppError("not_found", "We could not find that.", 404)
    content_type = request.headers.get("content-type", "")
    if not storage.verify_upload(key, content_type, size, exp, sig):
        raise AppError("forbidden", "That upload address is not valid.", 403)
    limit = get_settings().media_max_bytes
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > min(size, limit):
            raise AppError("file_too_large", "That photo is bigger than it said.", 413)
        chunks.append(chunk)
    if total != size:
        raise AppError("upload_mismatch", "The photo did not upload correctly.", 422)
    storage.save_incoming(key, b"".join(chunks))
    return _Ok()


# --- development only: stands in for the CDN (R2 + your image domain) --------------------------

public_files = APIRouter(tags=["media (development)"], include_in_schema=False)


@public_files.get("/media/{key:path}")
async def serve_public(key: str) -> FileResponse:
    storage = get_storage()
    path = storage.public_file(key) if isinstance(storage, LocalStorage) else None
    if path is None:
        raise AppError("not_found", "We could not find that.", 404)
    kind = {
        ".webm": "audio/webm",
        ".ogg": "audio/ogg",
        ".m4a": "audio/mp4",
        ".mp3": "audio/mpeg",
        ".aac": "audio/aac",
        ".avif": "image/avif",
    }
    return FileResponse(
        path, media_type=kind.get(path.suffix, "image/webp"), headers={"Cache-Control": IMMUTABLE}
    )
