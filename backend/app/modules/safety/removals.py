"""The people who look after a space taking someone out of it, and that person asking the team to look.

- Keepers (and the space's starter, and the team) can remove someone, with a short reason for the team.
  They can't remove a keeper, the starter, someone on the team, or themselves.
- The person is emailed that they were taken out, never by whom. Their posts there go out of sight, as when
  someone leaves, and they can't join again.
- They can ask the team to look at it, once, with a few words of their own. The team lets them back (they
  can join again) or keeps them out.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, conflict, not_found
from app.mailer import Mail, Mailer, get_mailer, send_quietly
from app.modules.accounts.deps import CurrentUser, Session, StaffUser
from app.modules.accounts.models import User
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.safety.models import SpaceRemoval
from app.modules.spaces.models import Space, SpaceMember
from app.modules.spaces.service import get_by_slug, is_keeper
from app.modules.updates import service as updates

router = APIRouter(prefix="/v1", tags=["safety"])
admin = APIRouter(prefix="/v1/admin/removals", tags=["admin"])
Mailing = Annotated[Mailer, Depends(get_mailer)]


class RemoveIn(BaseModel):
    note: str = Field(default="", max_length=300)  # for the team only


class AppealIn(BaseModel):
    note: str = Field(default="", max_length=500)


class RemovalOut(BaseModel):
    """One removal someone asked the team to look at."""

    space: str  # slug
    space_title: str
    person: PersonOut
    by: PersonOut | None  # the keeper who removed them, for the team only
    note: str  # the keeper's reason
    appeal: str  # their words
    removed_at: datetime
    appealed_at: datetime
    decided_at: datetime | None = None  # when the team kept them out


async def _looks_after(db: AsyncSession, space: Space, user: User) -> bool:
    return user.is_staff or space.created_by == user.id or await is_keeper(db, space.id, user.id)


def removed_mail(to: str, name: str, space: str) -> Mail:
    """Tells them they were taken out of a space, never by whom. The words are a draft for Josh."""
    first = name.split(" ")[0] if name else "there"
    return Mail(
        to=to,
        subject=f"You were removed from {space}",
        body=(
            f"Hi {first},\n\n"
            f"The people who look after {space} on Niamind have removed you from it.\n\n"
            "If you think this was a mistake, open the space in the app and choose "
            "“Ask the team to look at this”. The Niamind team will read it.\n\n"
            "The Niamind team\n"
        ),
    )


async def is_removed(db: AsyncSession, space_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    return bool(
        await db.scalar(
            select(
                exists().where(SpaceRemoval.space_id == space_id, SpaceRemoval.user_id == user_id)
            )
        )
    )


@router.post("/spaces/{slug}/members/{person_id}/remove", status_code=204)
async def remove(
    slug: str,
    person_id: uuid.UUID,
    body: RemoveIn,
    db: Session,
    user: CurrentUser,
    tasks: BackgroundTasks,
    mailer: Mailing,
) -> Response:
    space = await get_by_slug(db, slug)
    if not await _looks_after(db, space, user):
        raise not_found("We could not find that space.")
    person = await db.get(User, person_id)
    member = await db.get(SpaceMember, (space.id, person_id))
    if person is None or member is None:
        raise not_found("They aren't in this space.")
    if (
        person.id == user.id
        or person.is_staff
        or space.created_by == person.id
        or await is_keeper(db, space.id, person.id)
    ):
        raise AppError(
            "cant_remove", "People who look after a space can't be removed from it.", 422
        )
    await db.delete(member)
    db.add(
        SpaceRemoval(space_id=space.id, user_id=person.id, by_id=user.id, note=body.note.strip())
    )
    updates.tell(db, person.id, "removed", space=space.slug, title=space.title)
    await db.commit()
    tasks.add_task(
        send_quietly, mailer, removed_mail(person.email, person.display_name, space.title)
    )
    return Response(status_code=204)


@router.post("/spaces/{slug}/appeal", status_code=204)
async def appeal(slug: str, body: AppealIn, db: Session, user: CurrentUser) -> Response:
    """Ask the team to look at your removal. Once."""
    space = await get_by_slug(db, slug)
    r = await db.get(SpaceRemoval, (space.id, user.id))
    if r is None:
        raise not_found("You weren't removed from this space.")
    if r.appealed_at is not None:
        raise conflict("appealed", "You already asked. The team will look at it.")
    r.appeal = body.note.strip()
    r.appealed_at = datetime.now(UTC)
    await db.commit()
    return Response(status_code=204)


async def _removals(db: AsyncSession, decided: bool) -> list[RemovalOut]:
    q = select(SpaceRemoval, Space.slug, Space.title).join(Space, Space.id == SpaceRemoval.space_id)
    if decided:  # kept out by the team in the last 60 days, newest first
        q = q.where(SpaceRemoval.upheld_at >= datetime.now(UTC) - timedelta(days=60)).order_by(
            SpaceRemoval.upheld_at.desc()
        )
    else:  # asked, not decided yet, oldest ask first
        q = q.where(
            SpaceRemoval.appealed_at.is_not(None), SpaceRemoval.upheld_at.is_(None)
        ).order_by(SpaceRemoval.appealed_at)
    rows = list((await db.execute(q)).all())
    people = await people_by_id(
        db, {r.user_id for r, _, _ in rows} | {r.by_id for r, _, _ in rows if r.by_id}
    )
    return [
        RemovalOut(
            space=slug,
            space_title=title,
            person=people[r.user_id],
            by=people.get(r.by_id) if r.by_id else None,
            note=r.note,
            appeal=r.appeal or "",
            removed_at=r.created_at,
            appealed_at=r.appealed_at,
            decided_at=r.upheld_at,
        )
        for r, slug, title in rows
        if r.user_id in people and r.appealed_at is not None
    ]


@admin.get("", response_model=list[RemovalOut])
async def waiting(db: Session, _: StaffUser) -> list[RemovalOut]:
    """Removals people asked the team to look at, oldest ask first."""
    return await _removals(db, decided=False)


@admin.get("/decided", response_model=list[RemovalOut])
async def decided(db: Session, _: StaffUser) -> list[RemovalOut]:
    """Removals the team kept in the last 60 days. Let them back still works on these."""
    return await _removals(db, decided=True)


@admin.post("/{slug}/{person_id}/{action}", status_code=204)
async def decide(
    slug: str,
    person_id: uuid.UUID,
    action: Literal["undo", "uphold"],
    db: Session,
    _: StaffUser,
) -> Response:
    """Let them back (they can join again; nobody is told who decided) or keep them out."""
    space = await get_by_slug(db, slug)
    r = await db.get(SpaceRemoval, (space.id, person_id))
    if r is None:
        raise not_found("That isn't waiting any more.")
    if action == "undo":
        updates.tell(db, person_id, "let_back", space=space.slug, title=space.title)
        await db.execute(
            delete(SpaceRemoval).where(
                SpaceRemoval.space_id == space.id, SpaceRemoval.user_id == person_id
            )
        )
    else:
        r.upheld_at = datetime.now(UTC)
    await db.commit()
    return Response(status_code=204)
