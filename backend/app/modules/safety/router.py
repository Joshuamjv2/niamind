import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Response

from app.errors import not_found
from app.mailer import Mailer, get_mailer, send_quietly
from app.modules.accounts.deps import CurrentUser, Session, StaffUser
from app.modules.accounts.people import PersonOut
from app.modules.safety import service
from app.modules.safety.schemas import Kind, ReportGroupOut, ReportIn
from app.modules.spaces.service import get_by_slug, is_keeper
from app.modules.teamlog import service as teamlog
from app.redis import Cache
from app.security import ratelimit

router = APIRouter(prefix="/v1", tags=["safety"])
admin = APIRouter(prefix="/v1/admin/reports", tags=["admin"])
DAY = 86_400
REPORTS_PER_DAY = 20
Mail = Annotated[Mailer, Depends(get_mailer)]


@router.put("/people/{person_id}/block", status_code=204)
async def block(person_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    """Keep this person apart from you, both ways. They aren't told."""
    await service.block(db, user.id, person_id)
    return Response(status_code=204)


@router.delete("/people/{person_id}/block", status_code=204)
async def unblock(person_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    await service.unblock(db, user.id, person_id)
    return Response(status_code=204)


@router.get("/me/blocked", response_model=list[PersonOut])
async def blocked(db: Session, user: CurrentUser) -> list[PersonOut]:
    return await service.blocked(db, user.id)


@router.post("/reports", status_code=204)
async def report(
    body: ReportIn,
    db: Session,
    user: CurrentUser,
    redis: Cache,
    tasks: BackgroundTasks,
    mailer: Mail,
) -> Response:
    """Report a post, comment, room message, letter or person to the Niamind team. It's hidden for you at once."""
    await ratelimit.enforce(redis, f"rl:reports:{user.id}", REPORTS_PER_DAY, DAY)
    if await service.report(db, user.id, body):
        for to in await service.team_emails(db):
            tasks.add_task(send_quietly, mailer, service.danger_mail(to))
    return Response(status_code=204)


async def _keeper_of(db: Session, slug: str, user_id: uuid.UUID) -> uuid.UUID:
    space = await get_by_slug(db, slug)
    if not await is_keeper(db, space.id, user_id):
        raise not_found("We could not find that space.")
    return space.id


@router.get("/spaces/{slug}/reports", response_model=list[ReportGroupOut])
async def space_reports(slug: str, db: Session, user: CurrentUser) -> list[ReportGroupOut]:
    """For a space's keepers: reported posts and comments in it. Never who reported."""
    return await service.open_reports(db, await _keeper_of(db, slug, user.id))


@router.post("/spaces/{slug}/reports/{kind}/{target_id}/{action}", status_code=204)
async def keeper_act(
    slug: str,
    kind: Literal["post", "comment"],
    target_id: uuid.UUID,
    action: Literal["remove", "keep"],
    db: Session,
    user: CurrentUser,
) -> Response:
    """A keeper takes a reported post or comment down, or leaves it up."""
    space_id = await _keeper_of(db, slug, user.id)
    if action == "remove":
        await service.remove(db, kind, target_id, space_id)
    else:
        await service.keep(db, kind, target_id, space_id)
    return Response(status_code=204)


@admin.get("", response_model=list[ReportGroupOut])
async def open_reports(db: Session, _: StaffUser) -> list[ReportGroupOut]:
    return await service.open_reports(db)


@admin.get("/handled", response_model=list[ReportGroupOut])
async def handled(db: Session, _: StaffUser) -> list[ReportGroupOut]:
    """What the team decided in the last 60 days, newest first."""
    return await service.handled_reports(db)


@admin.post("/{kind}/{target_id}/put-back", status_code=204)
async def put_back(kind: Kind, target_id: uuid.UUID, db: Session, user: StaffUser) -> Response:
    """Undo a removal (posts and comments, for 30 days)."""
    await teamlog.note_report(db, user, kind, target_id, "put back")
    await service.put_back(db, kind, target_id)
    return Response(status_code=204)


@admin.post("/{kind}/{target_id}/wipe", status_code=204)
async def wipe(kind: Kind, target_id: uuid.UUID, db: Session, user: StaffUser) -> Response:
    """Delete it for good, now, with the copies we kept of it. Nothing can be put back."""
    if kind == "person":
        raise not_found("A person can't be deleted from here.")
    await teamlog.note_report(db, user, kind, target_id, "deleted for good")
    await service.wipe(db, kind, target_id)
    return Response(status_code=204)


@admin.post("/{kind}/{target_id}/lift", status_code=204)
async def lift(kind: Kind, target_id: uuid.UUID, db: Session, user: StaffUser) -> Response:
    """Undo a suspension."""
    await teamlog.note_report(db, user, kind, target_id, "lifted the suspension of", thing=False)
    await service.lift(db, kind, target_id)
    return Response(status_code=204)


@admin.post("/{kind}/{target_id}/remove", status_code=204)
async def remove(kind: Kind, target_id: uuid.UUID, db: Session, user: StaffUser) -> Response:
    await teamlog.note_report(db, user, kind, target_id, "removed")
    await service.remove(db, kind, target_id)
    return Response(status_code=204)


@admin.post("/{kind}/{target_id}/keep", status_code=204)
async def keep(kind: Kind, target_id: uuid.UUID, db: Session, user: StaffUser) -> Response:
    """Put it back (or dismiss): nothing wrong after all."""
    await teamlog.note_report(db, user, kind, target_id, "found nothing wrong with")
    await service.keep(db, kind, target_id)
    return Response(status_code=204)


@admin.post("/{kind}/{target_id}/suspend", status_code=204)
async def suspend(kind: Kind, target_id: uuid.UUID, db: Session, user: StaffUser) -> Response:
    await teamlog.note_report(db, user, kind, target_id, "suspended", thing=False)
    await service.suspend(db, kind, target_id, user.id)
    return Response(status_code=204)


@admin.post("/{kind}/{target_id}/reach-out", status_code=204)
async def reach_out(
    kind: Kind,
    target_id: uuid.UUID,
    db: Session,
    user: StaffUser,
    tasks: BackgroundTasks,
    mailer: Mail,
) -> Response:
    """A gentle email from the team to someone others were worried about."""
    await teamlog.note_report(db, user, kind, target_id, "reached out to", thing=False)
    mail = await service.reach_out(db, kind, target_id)
    if mail is not None:
        tasks.add_task(send_quietly, mailer, mail)
    return Response(status_code=204)
