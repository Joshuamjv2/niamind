from fastapi import APIRouter, Query, Response

from app.config import get_settings
from app.modules.accounts.deps import CurrentUser, Session
from app.modules.spaces import service
from app.modules.spaces.schemas import CreatedOut, CreateSpaceIn, JoinOut, SpaceOut
from app.redis import Cache
from app.security import ratelimit

router = APIRouter(prefix="/v1/spaces", tags=["spaces"])


@router.get("", response_model=list[SpaceOut])
async def list_spaces(
    db: Session, user: CurrentUser, joined: bool = Query(default=False)
) -> list[SpaceOut]:
    """Open spaces: all of them, or (joined=true) the ones you are in. No member counts, by design."""
    return await service.list_spaces(db, user.id, joined=joined)


@router.get("/discover", response_model=list[SpaceOut])
async def discover(
    db: Session, user: CurrentUser, q: str = Query(default="", max_length=60)
) -> list[SpaceOut]:
    """Spaces you could join, plus forming ones you are waiting on."""
    return await service.discover(db, user.id, q)


@router.post("", response_model=CreatedOut, status_code=201)
async def create_space(
    body: CreateSpaceIn, db: Session, user: CurrentUser, redis: Cache
) -> CreatedOut:
    """Start a space. It forms until enough people are in, then opens by itself."""
    await ratelimit.enforce(
        redis, f"rl:space-create:{user.id}", get_settings().spaces_created_per_day, 86_400
    )
    return CreatedOut(id=await service.create(db, user.id, body))


@router.post("/{slug}/join", response_model=JoinOut)
async def join(slug: str, db: Session, user: CurrentUser) -> JoinOut:
    """Open: you are in. Forming: you are on the waiting list."""
    return JoinOut(status="open" if await service.join(db, user.id, slug) == "open" else "forming")


@router.post("/{slug}/leave", status_code=204)
async def leave(slug: str, db: Session, user: CurrentUser) -> Response:
    await service.leave(db, user.id, slug)
    return Response(status_code=204)
