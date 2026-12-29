from typing import Annotated

from fastapi import APIRouter, Path, Query, Response

from app.modules.accounts.deps import ConfirmedUser, CurrentUser, Session
from app.modules.emojis import sending, service
from app.modules.emojis.schemas import (
    EmojiOut,
    LibraryOut,
    MakeIn,
    NameIn,
    SendIn,
    SentToOut,
    UsualNameIn,
)
from app.redis import Cache
from app.security import ratelimit

router = APIRouter(prefix="/v1/emojis", tags=["emojis"])
Code = Annotated[str, Path(pattern="^[a-z0-9]{6}$")]
DAY = 86_400
MADE_PER_DAY = 30


@router.get("", response_model=LibraryOut)
async def library(db: Session, user: CurrentUser) -> LibraryOut:
    """Yours: the ones you made or added, and your names for the usual ones."""
    return await service.library(db, user.id)


@router.get("/find", response_model=list[EmojiOut])
async def look_up(
    db: Session, user: CurrentUser, code: Annotated[list[str], Query(max_length=60)]
) -> list[EmojiOut]:
    """The pictures for codes seen in messages."""
    return await service.look_up(db, user.id, code)


@router.post("", response_model=EmojiOut, status_code=201)
async def make(body: MakeIn, db: Session, user: ConfirmedUser, redis: Cache) -> EmojiOut:
    """Make one from a photo you uploaded."""
    await ratelimit.enforce(redis, f"rl:emoji:{user.id}", MADE_PER_DAY, DAY)
    return await service.make(db, user.id, body.media_id, body.name)


@router.put("/names", status_code=204)
async def name_usual(body: UsualNameIn, db: Session, user: CurrentUser) -> Response:
    """Your own name for a usual emoji, or none."""
    await service.name_usual(db, user.id, body.emoji, body.name)
    return Response(status_code=204)


@router.post("/{code}/save", response_model=EmojiOut)
async def save(code: Code, db: Session, user: CurrentUser) -> EmojiOut:
    """Add one somebody used to your library."""
    return await service.save(db, user.id, code)


@router.post("/{code}/send", status_code=204)
async def send(
    code: Code, body: SendIn, db: Session, user: ConfirmedUser, redis: Cache
) -> Response:
    """Send one you can see to friends in your circle. The same one reaches the same friend once."""
    await ratelimit.enforce(redis, f"rl:emoji-sends:{user.id}", 60, DAY)
    await sending.send(db, user, code, set(body.to))
    return Response(status_code=204)


@router.get("/{code}/sent", response_model=SentToOut)
async def sent_by_me(code: Code, db: Session, user: CurrentUser) -> SentToOut:
    """The friends you already sent it to."""
    return SentToOut(people=await sending.sent_by_me(db, user.id, code))


@router.patch("/{code}", response_model=EmojiOut)
async def rename(code: Code, body: NameIn, db: Session, user: CurrentUser) -> EmojiOut:
    return await service.rename(db, user.id, code, body.name)


@router.delete("/{code}", status_code=204)
async def remove(code: Code, db: Session, user: CurrentUser) -> Response:
    """Out of your library; one you made goes everywhere."""
    await service.remove(db, user.id, code)
    return Response(status_code=204)
