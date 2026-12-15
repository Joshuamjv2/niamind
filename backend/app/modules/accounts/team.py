"""The Niamind team, managed from the app: who is on it. The command line (python -m app.cli staff) is
only for the first member, or for getting back in if nobody on the team can sign in."""

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.errors import conflict, not_found
from app.modules.accounts.deps import Session, StaffUser
from app.modules.accounts.models import User, UserStatus

team = APIRouter(prefix="/v1/admin/team", tags=["admin"])


class TeamMemberOut(BaseModel):
    name: str
    handle: str
    you: bool


class TeamAddIn(BaseModel):
    handle: str = Field(min_length=1, max_length=40)


def _clean(handle: str) -> str:
    return handle.strip().lstrip("@").lower()


@team.get("", response_model=list[TeamMemberOut])
async def list_team(db: Session, user: StaffUser) -> list[TeamMemberOut]:
    rows = await db.scalars(select(User).where(User.is_staff.is_(True)).order_by(User.display_name))
    return [
        TeamMemberOut(name=u.display_name, handle=f"@{u.handle}", you=u.id == user.id) for u in rows
    ]


@team.post("", status_code=204)
async def add_to_team(body: TeamAddIn, db: Session, user: StaffUser) -> Response:
    """Put someone on the team, by their handle. It applies to them at once."""
    person = await db.scalar(select(User).where(User.handle == _clean(body.handle)))
    if person is None or person.status != UserStatus.ACTIVE:
        raise not_found("Nobody has that handle.")
    person.is_staff = True
    await db.commit()
    return Response(status_code=204)


@team.delete("/{handle}", status_code=204)
async def remove_from_team(handle: str, db: Session, user: StaffUser) -> Response:
    """Take someone off the team (yourself too), as long as someone is left on it."""
    # lock the team's rows, so two people stepping down at once cannot leave nobody
    members = list(
        (await db.scalars(select(User).where(User.is_staff.is_(True)).with_for_update())).all()
    )
    person = next((u for u in members if u.handle == _clean(handle)), None)
    if person is None:
        raise not_found("That person is not on the team.")
    if len(members) < 2:
        raise conflict("last_on_team", "Someone has to stay on the team. Add another person first.")
    person.is_staff = False
    await db.commit()
    return Response(status_code=204)
