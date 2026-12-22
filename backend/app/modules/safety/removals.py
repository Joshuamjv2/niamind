"""The people who look after a space taking someone out of it, and that person asking them to come back.

- Keepers (and the space's starter, and the team) can remove someone, with a short reason only keepers see.
  They can't remove a keeper, the starter, someone on the team, or themselves.
- The person is emailed that they were taken out, never by whom. Their posts there go out of sight, as when
  someone leaves, and they can't join again.
- They can ask the keepers to let them back, once, with a few words of their own. The keepers decide; the
  Niamind team stays out of it. Yes: they can join again. No: the space is gone for them for good.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, conflict, not_found
from app.mail_look import Button, app_url, write
from app.mailer import Mail, Mailer, get_mailer, send_quietly
from app.modules.accounts.deps import CurrentUser, Session
from app.modules.accounts.models import User
from app.modules.safety.models import SpaceRemoval
from app.modules.spaces.models import Space, SpaceKeeper, SpaceMember
from app.modules.spaces.service import get_by_slug, is_keeper
from app.modules.teamlog import service as teamlog
from app.modules.updates import service as updates

router = APIRouter(prefix="/v1", tags=["safety"])
Mailing = Annotated[Mailer, Depends(get_mailer)]


class RemoveIn(BaseModel):
    note: str = Field(default="", max_length=300)  # for the keepers only, never the person


class AppealIn(BaseModel):
    note: str = Field(default="", max_length=500)


async def _looks_after(db: AsyncSession, space: Space, user: User) -> bool:
    return (
        user.acts_as_staff or space.created_by == user.id or await is_keeper(db, space.id, user.id)
    )


def removed_mail(to: str, name: str, space: str, slug: str) -> Mail:
    """Tells them they were taken out of a space, never by whom. The words are a draft for Josh."""
    first = name.split(" ")[0] if name else "there"
    return write(
        to,
        f"You were removed from {space}",
        f"You were removed from {space}",
        f"The people who look after {space} on Niamind have removed you from it.",
        "If you'd like to come back, open the space in the app and choose “Ask to come back”. "
        "The people who look after it will decide.",
        Button(f"Open {space}", app_url(f"/space/{slug}")),
        hi=first,
        sign="The Niamind team",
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
    if await teamlog.only_as_team(db, user, space):
        teamlog.note(db, user, "removed {person} from a space", person=person.id, place=space.title)
    await db.delete(member)
    db.add(
        SpaceRemoval(space_id=space.id, user_id=person.id, by_id=user.id, note=body.note.strip())
    )
    updates.tell(db, person.id, "removed", space=space.slug, title=space.title)
    await db.commit()
    tasks.add_task(
        send_quietly,
        mailer,
        removed_mail(person.email, person.display_name, space.title, space.slug),
    )
    return Response(status_code=204)


async def _keeps(db: AsyncSession, space: Space, user: User) -> bool:
    """Its starter or a keeper: the ones who answer. Not the team as such."""
    return space.created_by == user.id or await is_keeper(db, space.id, user.id)


@router.post("/spaces/{slug}/appeal", status_code=204)
async def appeal(slug: str, body: AppealIn, db: Session, user: CurrentUser) -> Response:
    """Ask the keepers to let you back. Once."""
    space = await get_by_slug(db, slug)
    r = await db.get(SpaceRemoval, (space.id, user.id))
    if r is None or r.upheld_at is not None:
        raise not_found("We could not find that space.")
    if r.appealed_at is not None:
        raise conflict("appealed", "You already asked. The keepers will answer.")
    r.appeal = body.note.strip()
    r.appealed_at = datetime.now(UTC)
    keepers = set(
        await db.scalars(select(SpaceKeeper.user_id).where(SpaceKeeper.space_id == space.id))
    )
    if space.created_by:
        keepers.add(space.created_by)
    for k in keepers:
        updates.tell(
            db, k, "asked_back", who=user.display_name, space=space.slug, title=space.title
        )
    await db.commit()
    return Response(status_code=204)


@router.post("/spaces/{slug}/asking/{person_id}/{answer}", status_code=204)
async def answer(
    slug: str,
    person_id: uuid.UUID,
    answer: Literal["yes", "no"],
    db: Session,
    user: CurrentUser,
) -> Response:
    """Yes: they can join again. No: final; the space is gone for them. They're never told who answered."""
    space = await get_by_slug(db, slug)
    if not await _keeps(db, space, user):
        raise not_found("We could not find that space.")
    r = await db.get(SpaceRemoval, (space.id, person_id))
    if r is None or r.appealed_at is None or r.upheld_at is not None:
        raise not_found("That isn't waiting any more.")
    if answer == "yes":
        await db.delete(r)
        updates.tell(db, person_id, "let_back", space=space.slug, title=space.title)
    else:
        r.upheld_at = datetime.now(UTC)
    await db.commit()
    return Response(status_code=204)
