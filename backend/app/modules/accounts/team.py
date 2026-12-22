"""The Niamind team, managed from the app: who is on it, and Niamind's own accounts (@niamind and the like). The command line (python -m app.cli staff) is
only for the first member, or for getting back in if nobody on the team can sign in."""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import ColumnElement, exists, or_, select
from sqlalchemy.exc import IntegrityError

from app.errors import conflict, not_found
from app.mailer import Mailer, get_mailer, send_quietly
from app.modules.accounts import two_step
from app.modules.accounts.deps import Session, StaffUser
from app.modules.accounts.models import OAuthIdentity, Profile, TwoStep, User, UserStatus
from app.modules.accounts.schemas import TwoStepCodeIn
from app.modules.accounts.service import field_error, revoke_all
from app.modules.teamlog import service as teamlog
from app.redis import Cache
from app.security import passwords

team = APIRouter(prefix="/v1/admin/team", tags=["admin"])


class TeamMemberOut(BaseModel):
    name: str
    handle: str
    you: bool
    two_step: bool  # they have two-step sign-in set up


class TeamAddIn(BaseModel):
    handle: str = Field(min_length=1, max_length=40)


def _clean(handle: str) -> str:
    return handle.strip().lstrip("@").lower()


@team.get("", response_model=list[TeamMemberOut])
async def list_team(db: Session, user: StaffUser) -> list[TeamMemberOut]:
    rows = await db.execute(
        select(User, TwoStep.secret.is_not(None))
        .outerjoin(TwoStep, TwoStep.user_id == User.id)
        .where(User.is_staff.is_(True))
        .order_by(User.display_name)
    )
    return [
        TeamMemberOut(
            name=u.display_name, handle=f"@{u.handle}", you=u.id == user.id, two_step=bool(on)
        )
        for u, on in rows
    ]


@team.post("", status_code=204)
async def add_to_team(body: TeamAddIn, db: Session, user: StaffUser) -> Response:
    """Put someone on the team, by their handle. It applies to them at once."""
    person = await db.scalar(select(User).where(User.handle == _clean(body.handle)))
    if person is None or person.status != UserStatus.ACTIVE:
        raise not_found("Nobody has that handle.")
    if not person.is_staff:
        teamlog.note(db, user, "added {person} to the team", person=person.id)
    person.is_staff = True
    await db.commit()
    return Response(status_code=204)


@team.post("/{handle}/two-step/reset", status_code=204)
async def reset_two_step(
    handle: str,
    body: TwoStepCodeIn,
    db: Session,
    redis: Cache,
    user: StaffUser,
    tasks: BackgroundTasks,
    mailer: Annotated[Mailer, Depends(get_mailer)],
) -> Response:
    """A teammate lost their phone and their backup codes. Your own 6 digits first; they're emailed, and
    signed out everywhere."""
    person = await db.scalar(
        select(User).where(User.handle == _clean(handle), User.is_staff.is_(True))
    )
    if person is None or person.id == user.id:
        raise not_found("That person is not on the team.")
    await two_step.check(db, redis, user, body.code, backup_ok=False)
    await two_step.turn_off(db, person.id)
    await revoke_all(db, person)
    teamlog.note(db, user, "reset two-step sign-in for {person}", person=person.id)
    await db.commit()
    tasks.add_task(send_quietly, mailer, two_step.reset_mail(person, user.display_name))
    return Response(status_code=204)


class OwnAccountOut(BaseModel):
    handle: str
    name: str
    ready: bool  # false: it exists, but nobody can sign in to it yet


class OwnAccountIn(BaseModel):
    handle: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=40, pattern=r"^[^\x00-\x1f\x7f<>]+$")
    email: EmailStr = Field(max_length=254)


def _can_sign_in(u: type[User]) -> ColumnElement[bool]:
    return or_(u.password_hash.is_not(None), exists().where(OAuthIdentity.user_id == u.id))


@team.get("/accounts", response_model=list[OwnAccountOut])
async def own_accounts(db: Session, _: StaffUser) -> list[OwnAccountOut]:
    """Niamind's own accounts: the ones whose handle only we can have."""
    rows = await db.execute(
        select(User.handle, User.display_name, _can_sign_in(User))
        .where(User.handle.like("%n%"))
        .order_by(User.handle)
    )
    return [
        OwnAccountOut(handle=f"@{h}", name=n, ready=ready)
        for h, n, ready in rows
        if passwords.is_ours(h)
    ]


class PretendingOut(BaseModel):
    handle: str
    name: str


@team.get("/accounts/pretending", response_model=list[PretendingOut])
async def pretending(db: Session, _: StaffUser) -> list[PretendingOut]:
    """People already called Niamind, from before that name was kept for us."""
    rows = await db.execute(select(User.handle, User.display_name).order_by(User.handle))
    return [
        PretendingOut(handle=f"@{h}", name=n)
        for h, n in rows
        if passwords.sounds_like_us(n) and not passwords.is_ours(h)
    ]


@team.post("/accounts", status_code=204)
async def set_up_own_account(body: OwnAccountIn, db: Session, user: StaffUser) -> Response:
    """Make one of Niamind's own accounts, or finish one nobody can sign in to yet (@niamind, which hosts the
    porch). No password is set here: whoever reads that email chooses it with "Forgot password"."""
    handle, email = _clean(body.handle), str(body.email).strip().lower()
    if not passwords.HANDLE_RE.match(handle):
        raise field_error(
            "handle", "Handles are 3 to 20 characters: letters, numbers and underscores."
        )
    if not passwords.is_ours(handle):
        raise field_error("handle", "Only for handles with Niamind in them.")
    if await db.scalar(select(User.id).where(User.email == email, User.handle != handle)):
        raise conflict("email_taken", "That email already has an account. Use another one.")
    account = await db.scalar(select(User).where(User.handle == handle).with_for_update())
    if account is None:
        account = User(handle=handle, email=email, display_name=body.name.strip())
        db.add(account)
        await db.flush()
    elif await db.scalar(select(_can_sign_in(User)).where(User.id == account.id)):
        raise conflict("in_use", "Someone can already sign in to that account.")
    account.email = email
    account.display_name = body.name.strip()
    if await db.get(Profile, account.id) is None:
        db.add(Profile(user_id=account.id))
    teamlog.note(db, user, f"set up the account @{handle}")
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise conflict("in_use", "That handle or email was just taken.") from None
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
    if person.id == user.id:
        teamlog.note(db, user, "left the team")
    else:
        teamlog.note(db, user, "took {person} off the team", person=person.id)
    await two_step.turn_off(db, person.id)
    await db.commit()
    return Response(status_code=204)
