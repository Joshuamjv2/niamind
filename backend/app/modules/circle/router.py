import uuid

from fastapi import APIRouter, Query, Response
from sqlalchemy import select

from app import live
from app.config import get_settings
from app.modules.accounts.deps import ConfirmedUser, CurrentUser, Session
from app.modules.accounts.people import PersonOut
from app.modules.circle import service
from app.modules.circle.models import FriendRequest
from app.modules.circle.schemas import (
    AskIn,
    AskOut,
    CircleOut,
    LetterIn,
    LetterOut,
    PersonCardOut,
    SentOut,
    StampsOut,
)
from app.redis import Cache
from app.security import ratelimit

router = APIRouter(tags=["circle"])
NO_CONTENT = Response(status_code=204)


async def _circle_changed(*people: uuid.UUID | None) -> None:
    for p in {x for x in people if x}:
        await live.user_changed(p, "circle")


async def _request_people(
    db: Session, request_id: uuid.UUID
) -> tuple[uuid.UUID | None, uuid.UUID | None]:
    row = (
        await db.execute(
            select(FriendRequest.from_id, FriendRequest.to_id).where(FriendRequest.id == request_id)
        )
    ).first()
    return (row[0], row[1]) if row else (None, None)


@router.get("/v1/circle", response_model=CircleOut)
async def circle(db: Session, user: CurrentUser) -> CircleOut:
    """Your friends, people asking you, and people you asked. No counts anywhere."""
    return await service.circle(db, user.id)


@router.post("/v1/circle/requests", response_model=AskOut)
async def ask(body: AskIn, db: Session, user: ConfirmedUser, redis: Cache) -> AskOut:
    """Ask someone you share a space with. If they already asked you, you are friends now."""
    await ratelimit.enforce(
        redis, f"rl:friend-ask:{user.id}", get_settings().friend_requests_per_day, 86_400
    )
    relation = await service.ask(db, user.id, body.to)
    await _circle_changed(user.id, body.to)
    return AskOut(relation=relation)


@router.post("/v1/circle/requests/{request_id}/accept", status_code=204)
async def accept(request_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    people = await _request_people(db, request_id)
    await service.accept(db, user.id, request_id)
    await _circle_changed(*people)
    return NO_CONTENT


@router.delete("/v1/circle/requests/{request_id}", status_code=204)
async def drop_request(request_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    """Not now (theirs) or take it back (yours). Nobody is told."""
    people = await _request_people(db, request_id)
    await service.drop_request(db, user.id, request_id)
    await _circle_changed(*people)
    return NO_CONTENT


@router.delete("/v1/circle/asked/{person_id}", status_code=204)
async def take_back(person_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.take_back(db, user.id, person_id)
    await _circle_changed(user.id, person_id)
    return NO_CONTENT


@router.delete("/v1/circle/friends/{person_id}", status_code=204)
async def unfriend(person_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.unfriend(db, user.id, person_id)
    await _circle_changed(user.id, person_id)
    return NO_CONTENT


@router.get("/v1/people", response_model=list[PersonOut])
async def find_people(
    db: Session, user: CurrentUser, q: str = Query("", max_length=60)
) -> list[PersonOut]:
    """Search by name or handle among your friends and the people in your spaces."""
    return await service.find_people(db, user.id, q)


@router.get("/v1/people/close", response_model=list[PersonOut])
async def close_people(db: Session, user: CurrentUser) -> list[PersonOut]:
    """Your friends you've been in touch with most lately (letters, comments, hearts): the search page
    shows them before you type."""
    return await service.closest_friends(db, user.id)


@router.get(
    "/v1/people/{person_id}", response_model=PersonCardOut, response_model_exclude_none=True
)
async def person(person_id: uuid.UUID, db: Session, user: CurrentUser) -> PersonCardOut:
    """Someone you share a space with (or a friend): who they are to you, and where you both are."""
    return await service.person(db, user.id, person_id, owner=user.is_owner)


@router.get("/v1/me/stamps", response_model=StampsOut)
async def stamps(db: Session, user: CurrentUser) -> StampsOut:
    return await service.stamps(db, user)


@router.get("/v1/letters", response_model=list[LetterOut])
async def letters(db: Session, user: CurrentUser) -> list[LetterOut]:
    """Letters you wrote, and letters to you that have arrived."""
    return await service.letters(db, user.id)


@router.post("/v1/letters", response_model=SentOut, status_code=201)
async def send(body: LetterIn, db: Session, user: ConfirmedUser) -> SentOut:
    """One stamp. Arrives at the next post. `not_friends`, `no_stamps`, `one_waiting`."""
    lt = await service.send(db, user, body)
    return SentOut(id=lt.id, deliver_at=lt.deliver_at, held=lt.held)


@router.get("/v1/letters/{letter_id}", response_model=LetterOut)
async def letter(letter_id: uuid.UUID, db: Session, user: CurrentUser) -> LetterOut:
    return await service.letter(db, user.id, letter_id)


@router.post("/v1/letters/{letter_id}/opened", status_code=204)
async def opened(letter_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.mark_opened(db, user.id, letter_id)
    return NO_CONTENT
