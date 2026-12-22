import uuid
from typing import Annotated

from fastapi import APIRouter, Path, Query, Request, Response

from app.errors import AppError
from app.modules.accounts.deps import CurrentUser, Session
from app.modules.journal import service
from app.modules.journal.schemas import (
    CopyOut,
    ItemsIn,
    ItemsOut,
    JournalOut,
    LockIn,
    SavedOut,
    SpareIn,
)
from app.redis import Cache

router = APIRouter(prefix="/v1/journal", tags=["journal"])
Item = Annotated[str, Path(pattern=r"^[A-Za-z0-9._-]{1,64}$")]


@router.get("", response_model=JournalOut)
async def mine(db: Session, user: CurrentUser) -> JournalOut:
    """Is there a copy of your journal in your account? With what a device needs to open it, given the code."""
    return JournalOut(copy_=await service.find(db, user.id))


@router.post("", response_model=CopyOut, status_code=201)
async def start(body: LockIn, db: Session, user: CurrentUser) -> CopyOut:
    return await service.start(db, user.id, body)


@router.put("/{copy_id}/code", status_code=204)
async def change_code(copy_id: uuid.UUID, body: LockIn, db: Session, user: CurrentUser) -> Response:
    """A new code: only the key is locked again, not the whole journal. The code itself never comes here."""
    await service.change_code(db, user.id, copy_id, body)
    return Response(status_code=204)


@router.put("/{copy_id}/spare", status_code=204)
async def keep_spare(
    copy_id: uuid.UUID, body: SpareIn, db: Session, user: CurrentUser, redis: Cache
) -> Response:
    """Let your password open the copy too, in case the code is lost. `invalid_credentials`, `no_password`."""
    await service.keep_spare(db, user, copy_id, body, redis)
    return Response(status_code=204)


@router.delete("/{copy_id}", status_code=204)
async def stop(copy_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.stop(db, user.id, copy_id)
    return Response(status_code=204)


@router.get("/{copy_id}/items", response_model=ItemsOut)
async def items(
    copy_id: uuid.UUID, db: Session, user: CurrentUser, since: int = Query(default=0, ge=0)
) -> ItemsOut:
    return await service.changed_since(db, user.id, copy_id, since)


@router.post("/{copy_id}/items", response_model=SavedOut)
async def save_items(copy_id: uuid.UUID, body: ItemsIn, db: Session, user: CurrentUser) -> SavedOut:
    """Small things, many at once."""
    wanted = {i.id: i.data for i in body.items}
    return await service.save(db, user.id, copy_id, list(wanted.items()))


@router.put("/{copy_id}/items/{item_id}", response_model=SavedOut)
async def save_big(
    copy_id: uuid.UUID, item_id: Item, request: Request, db: Session, user: CurrentUser
) -> SavedOut:
    """One big thing (a recording): the locked bytes are the body."""
    if int(request.headers.get("content-length") or 0) > service.ITEM_MAX:
        raise AppError("too_big", "That's too big to keep.", 413)
    data = await request.body()
    if not data:
        raise AppError("empty", "There was nothing to keep.", 422)
    return await service.save(db, user.id, copy_id, [(item_id, data)])


@router.get("/{copy_id}/items/{item_id}/data")
async def data(copy_id: uuid.UUID, item_id: Item, db: Session, user: CurrentUser) -> Response:
    return Response(
        await service.read(db, user.id, copy_id, item_id), media_type="application/octet-stream"
    )
