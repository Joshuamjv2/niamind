import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Path, Query, Request, Response

from app.errors import AppError
from app.mailer import Mailer, get_mailer, send_quietly
from app.modules.accounts import service as accounts
from app.modules.accounts.deps import CurrentUser, Session
from app.modules.accounts.models import User
from app.modules.journal import locking, old_copy, service
from app.modules.journal.schemas import (
    EntriesIn,
    EntriesOut,
    ForgotIn,
    JournalOut,
    KeyOut,
    LockIn,
    OldItemsOut,
    OpenIn,
    SavedOut,
)
from app.redis import Cache

router = APIRouter(prefix="/v1/journal", tags=["journal"])
Entry = Annotated[str, Path(pattern=r"^[A-Za-z0-9._-]{1,64}$")]


async def _opened(db: Session, user: CurrentUser, redis: Cache, request: Request) -> User:
    """`journal_locked` (423) unless there's no lock, or this device has opened it."""
    if not await locking.is_open(redis, await locking.mine(db, user.id), request):
        raise locking.locked()
    return user


Opened = Annotated[User, Depends(_opened)]


@router.get("", response_model=JournalOut)
async def mine(db: Session, user: CurrentUser, redis: Cache, request: Request) -> JournalOut:
    """Is it locked, and may this device see inside right now? Asking keeps it open."""
    j = await locking.mine(db, user.id)
    out = JournalOut(
        lock=j.lock_hash is not None,
        open=await locking.is_open(redis, j, request),
        old_copy=await old_copy.find(db, user.id),
    )
    await db.commit()
    return out


@router.get("/entries", response_model=EntriesOut)
async def entries(db: Session, user: Opened, since: int = Query(default=0, ge=0)) -> EntriesOut:
    """Everything saved or removed after `since`, oldest change first."""
    return await service.since(db, user.id, since)


@router.put("/entries", response_model=SavedOut)
async def save(body: EntriesIn, db: Session, user: Opened) -> SavedOut:
    return await service.save(db, user.id, body.entries, keep=body.keep)


@router.put("/recordings/{entry_id}", response_model=SavedOut)
async def save_recording(
    entry_id: Entry,
    request: Request,
    db: Session,
    user: Opened,
    secs: int = Query(ge=1, le=600),
    date: int = Query(ge=0),
    keep: bool = False,
) -> SavedOut:
    """A voice note: the sound is the body."""
    if int(request.headers.get("content-length") or 0) > service.RECORDING_MAX:
        raise AppError("too_big", "That's too big to keep.", 413)
    data = await request.body()
    return await service.save_recording(
        db, user.id, entry_id, data, secs=secs, date=date, keep=keep
    )


@router.get("/recordings/{entry_id}")
async def recording(entry_id: Entry, db: Session, user: Opened) -> Response:
    data, ctype = await service.recording(db, user.id, entry_id)
    return Response(content=data, media_type=ctype)


# ---------- the lock ----------


@router.put("/lock", response_model=KeyOut)
async def lock(body: LockIn, db: Session, user: Opened, redis: Cache) -> KeyOut:
    """Put a lock on it, or change it (it has to be open)."""
    return KeyOut(key=await locking.put_on(db, redis, user, body.word))


@router.delete("/lock", status_code=204)
async def take_lock_off(db: Session, user: Opened) -> Response:
    await locking.take_off(db, user.id)
    return Response(status_code=204)


@router.post("/open", response_model=KeyOut)
async def open_it(body: OpenIn, db: Session, user: CurrentUser, redis: Cache) -> KeyOut:
    """`wrong_word`; `rate_limited` after a few."""
    return KeyOut(key=await locking.open_it(db, redis, user, body.word))


@router.post("/forgot/code", status_code=204)
async def forgot_code(
    db: Session,
    user: CurrentUser,
    redis: Cache,
    tasks: BackgroundTasks,
    mailer: Annotated[Mailer, Depends(get_mailer)],
) -> Response:
    """Email them a code that takes the lock off."""
    tasks.add_task(send_quietly, mailer, await accounts.journal_code_mail(db, redis, user))
    return Response(status_code=204)


@router.post("/forgot", status_code=204)
async def forgot(body: ForgotIn, db: Session, user: CurrentUser, redis: Cache) -> Response:
    """Their Niamind password or the emailed code takes the lock off. `invalid_credentials`, `no_password`,
    `code_invalid`."""
    await locking.forgot(db, redis, user, body)
    return Response(status_code=204)


# ---------- a copy from before, locked with a code ----------


@router.get("/{copy_id}/items", response_model=OldItemsOut)
async def old_items(
    copy_id: uuid.UUID, db: Session, user: CurrentUser, since: int = Query(default=0, ge=0)
) -> OldItemsOut:
    return await old_copy.since(db, user.id, copy_id, since)


@router.get("/{copy_id}/items/{item_id}/data")
async def old_data(copy_id: uuid.UUID, item_id: Entry, db: Session, user: CurrentUser) -> Response:
    data = await old_copy.read(db, user.id, copy_id, item_id)
    return Response(content=data, media_type="application/octet-stream")


@router.delete("/{copy_id}", status_code=204)
async def old_done(copy_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    """Everything in it has been moved."""
    await old_copy.done(db, user.id, copy_id)
    return Response(status_code=204)
