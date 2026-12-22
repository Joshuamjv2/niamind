from fastapi import APIRouter, Query, Response

from app.config import get_settings
from app.modules.accounts.deps import CurrentUser, Session, StaffUser
from app.modules.spaces import service
from app.modules.spaces.schemas import (
    AdminSpaceOut,
    CreatedOut,
    CreateSpaceIn,
    JoinIn,
    JoinOut,
    KeeperIn,
    SpaceOut,
    UpdateSpaceIn,
)
from app.modules.spaces.service import get_by_slug
from app.modules.teamlog import service as teamlog
from app.redis import Cache
from app.security import ratelimit

router = APIRouter(prefix="/v1/spaces", tags=["spaces"])


@router.get("", response_model=list[SpaceOut])
async def list_spaces(
    db: Session, user: CurrentUser, joined: bool = Query(default=False)
) -> list[SpaceOut]:
    """Open spaces: all of them, or (joined=true) the ones you are in. No member counts, by design."""
    return await service.list_spaces(db, user.id, joined=joined, staff=user.acts_as_staff)


@router.get("/discover", response_model=list[SpaceOut])
async def discover(
    db: Session, user: CurrentUser, q: str = Query(default="", max_length=60)
) -> list[SpaceOut]:
    """Spaces you could join, plus forming ones you are waiting on."""
    return await service.discover(db, user.id, q, staff=user.acts_as_staff)


@router.post("", response_model=CreatedOut, status_code=201)
async def create_space(
    body: CreateSpaceIn, db: Session, user: CurrentUser, redis: Cache
) -> CreatedOut:
    """Start a space. It forms until enough people are in, then opens by itself. The team's opens now."""
    if not user.acts_as_staff:
        await ratelimit.enforce(
            redis, f"rl:space-create:{user.id}", get_settings().spaces_created_per_day, 86_400
        )
    return CreatedOut(id=await service.create(db, user.id, body, staff=user.acts_as_staff))


@router.get("/for-you", response_model=list[SpaceOut])
async def for_you(db: Session, user: CurrentUser) -> list[SpaceOut]:
    """Spaces you're not in yet: the ones about your interests first, then the liveliest."""
    return await service.for_you(db, user.id, staff=user.acts_as_staff)


@router.get("/search", response_model=list[SpaceOut])
async def search(
    db: Session, user: CurrentUser, q: str = Query("", max_length=60)
) -> list[SpaceOut]:
    """Spaces by name or description, including the ones you're in."""
    return await service.search(db, user.id, q, staff=user.acts_as_staff)


@router.get("/{slug}", response_model=SpaceOut)
async def one(slug: str, db: Session, user: CurrentUser) -> SpaceOut:
    """One space, whether you are in it or not (the page you land on from its link)."""
    return await service.one(db, user.id, slug, staff=user.acts_as_staff)


@router.post("/{slug}/join", response_model=JoinOut)
async def join(slug: str, db: Session, user: CurrentUser, body: JoinIn | None = None) -> JoinOut:
    """Open: you are in. Forming: you are on the waiting list. A space with house rules needs agree_rules."""
    status = await service.join(
        db, user.id, slug, body.agree_rules if body else False, body.via if body else None
    )
    return JoinOut(status="open" if status == "open" else "forming")


@router.patch("/{slug}", status_code=204)
async def update_space(slug: str, body: UpdateSpaceIn, db: Session, user: CurrentUser) -> Response:
    """Its starter, a keeper or the team changes the name, about, look, photos or house rules."""
    space = await get_by_slug(db, slug)
    if await teamlog.only_as_team(db, user, space):
        teamlog.note(db, user, "changed a space", place=space.title)
    await service.update(db, user.id, slug, body, staff=user.acts_as_staff)
    return Response(status_code=204)


@router.delete("/{slug}", status_code=204)
async def delete_space(slug: str, db: Session, user: CurrentUser) -> Response:
    """The starter deletes it while it is still forming; the team can delete any space."""
    space = await get_by_slug(db, slug)
    if await teamlog.only_as_team(db, user, space) or (
        user.acts_as_staff and space.status == "open"
    ):
        teamlog.note(db, user, f"deleted the space {teamlog.named(space.title)}")
    await service.remove(db, user.id, slug, staff=user.acts_as_staff)
    return Response(status_code=204)


@router.post("/{slug}/leave", status_code=204)
async def leave(slug: str, db: Session, user: CurrentUser) -> Response:
    await service.leave(db, user.id, slug)
    return Response(status_code=204)


@router.post("/{slug}/keepers", status_code=204)
async def share_keeping(slug: str, body: KeeperIn, db: Session, user: CurrentUser) -> Response:
    """Those who look after a space can ask another member to look after it too. `not_member`, `not_yours`."""
    space = await get_by_slug(db, slug)
    if await teamlog.only_as_team(db, user, space):
        await service.note_keeper(db, user, space, body.handle, on=True)
    await service.share_keeping(db, user.id, slug, body.handle, staff=user.acts_as_staff)
    return Response(status_code=204)


@router.delete("/{slug}/keepers/{handle}", status_code=204)
async def stop_keeping(slug: str, handle: str, db: Session, user: CurrentUser) -> Response:
    """Step down, or take another keeper off. `starter_keeper`, `not_yours`."""
    space = await get_by_slug(db, slug)
    if await teamlog.only_as_team(db, user, space):
        await service.note_keeper(db, user, space, handle, on=False)
    await service.stop_keeping(db, user.id, slug, handle, staff=user.acts_as_staff)
    return Response(status_code=204)


admin = APIRouter(prefix="/v1/admin", tags=["admin"])


@admin.get("/spaces", response_model=list[AdminSpaceOut])
async def admin_spaces(db: Session, user: StaffUser) -> list[AdminSpaceOut]:
    """The team: every space, open and forming, with its numbers and keepers."""
    return await service.admin_list(db, user.id)


@admin.post("/spaces/{slug}/keepers", status_code=204)
async def add_keeper(slug: str, body: KeeperIn, db: Session, user: StaffUser) -> Response:
    """Put someone in charge of a space, by their handle."""
    await service.note_keeper(db, user, await get_by_slug(db, slug), body.handle, on=True)
    await service.add_keeper(db, user.id, slug, body.handle)
    return Response(status_code=204)


@admin.delete("/spaces/{slug}/keepers/{handle}", status_code=204)
async def remove_keeper(slug: str, handle: str, db: Session, user: StaffUser) -> Response:
    await service.note_keeper(db, user, await get_by_slug(db, slug), handle, on=False)
    await service.remove_keeper(db, slug, handle)
    return Response(status_code=204)
