import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Response

from app.mailer import Mailer, get_mailer, send_quietly
from app.modules.accounts.deps import CurrentUser, Session, StaffUser
from app.modules.accounts.people import PersonOut
from app.modules.safety import service
from app.modules.safety.schemas import Kind, ReportGroupOut, ReportIn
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


@admin.get("", response_model=list[ReportGroupOut])
async def open_reports(db: Session, _: StaffUser) -> list[ReportGroupOut]:
    return await service.open_reports(db)


@admin.post("/{kind}/{target_id}/remove", status_code=204)
async def remove(kind: Kind, target_id: uuid.UUID, db: Session, _: StaffUser) -> Response:
    await service.remove(db, kind, target_id)
    return Response(status_code=204)


@admin.post("/{kind}/{target_id}/keep", status_code=204)
async def keep(kind: Kind, target_id: uuid.UUID, db: Session, _: StaffUser) -> Response:
    """Put it back (or dismiss): nothing wrong after all."""
    await service.keep(db, kind, target_id)
    return Response(status_code=204)


@admin.post("/{kind}/{target_id}/suspend", status_code=204)
async def suspend(kind: Kind, target_id: uuid.UUID, db: Session, user: StaffUser) -> Response:
    await service.suspend(db, kind, target_id, user.id)
    return Response(status_code=204)


@admin.post("/{kind}/{target_id}/reach-out", status_code=204)
async def reach_out(
    kind: Kind,
    target_id: uuid.UUID,
    db: Session,
    _: StaffUser,
    tasks: BackgroundTasks,
    mailer: Mail,
) -> Response:
    """A gentle email from the team to someone others were worried about."""
    mail = await service.reach_out(db, kind, target_id)
    if mail is not None:
        tasks.add_task(send_quietly, mailer, mail)
    return Response(status_code=204)
