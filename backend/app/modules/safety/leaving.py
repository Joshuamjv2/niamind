"""Deleting your own account.

They type their password, and are signed out everywhere. From then nobody sees them or anything of theirs (the
rule is in rules.py, `leaving`), the rooms they host close, and an email says until when they can change their
mind: signing in and choosing to keep it brings everything back but the rooms. After that the worker deletes it
all, the same way the team does (removal.py).
"""

import logging
import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends
from pydantic import BaseModel
from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app import live
from app.errors import AppError
from app.mail_look import Button, Small, app_url, write
from app.mailer import Mail, Mailer, get_mailer, send_quietly
from app.modules.accounts.deps import CurrentUser, Session
from app.modules.accounts.models import User, UserStatus
from app.modules.accounts.schemas import Password, Strict
from app.modules.accounts.service import CHANGE_OF_MIND, check_password, goes_at, revoke_all
from app.modules.rooms import service as rooms
from app.modules.rooms.models import Room
from app.modules.safety.removal import delete_account
from app.modules.safety.rules import leaving
from app.modules.spaces.models import Space, SpaceKeeper, SpaceMember
from app.redis import Cache
from app.security.passwords import is_ours
from app.timezones import zone

log = logging.getLogger("niamind.leaving")

router = APIRouter(prefix="/v1/me/delete", tags=["me"])


class LeaveIn(Strict):
    password: Password


class GoesOut(BaseModel):
    goes_at: datetime


class NeedsKeeperOut(BaseModel):
    id: str  # its slug
    title: str


async def only_keeper_of(db: AsyncSession, who: uuid.UUID) -> list[Space]:
    """Spaces with other people in them that nobody else looks after."""
    other, member = aliased(SpaceKeeper), aliased(SpaceMember)
    return list(
        await db.scalars(
            select(Space)
            .join(SpaceKeeper, SpaceKeeper.space_id == Space.id)
            .where(
                SpaceKeeper.user_id == who,
                Space.status == "open",
                ~exists().where(
                    other.space_id == Space.id,
                    other.user_id != who,
                    other.user_id.not_in(leaving()),
                ),
                exists().where(member.space_id == Space.id, member.user_id != who),
            )
            .order_by(Space.title)
        )
    )


def goodbye_mail(user: User) -> Mail:
    day = goes_at(user).astimezone(zone(user.timezone))
    return write(
        user.email,
        "Your Niamind account is being deleted",
        "Goodbye for now",
        f"Everything goes on {day:%A} {day.day} {day:%B}. Until then, nobody can see you.",
        Button("Keep my account", app_url("/auth/login")),
        Small(
            "If this wasn't you, choose a new password first, then sign in and keep your account."
        ),
    )


@router.get("", response_model=list[NeedsKeeperOut])
async def before(db: Session, user: CurrentUser) -> list[NeedsKeeperOut]:
    """What to sort out first, if they like: spaces only they look after."""
    return [NeedsKeeperOut(id=s.slug, title=s.title) for s in await only_keeper_of(db, user.id)]


@router.post("", response_model=GoesOut)
async def ask(
    body: LeaveIn,
    db: Session,
    user: CurrentUser,
    redis: Cache,
    tasks: BackgroundTasks,
    mailer: Annotated[Mailer, Depends(get_mailer)],
) -> GoesOut:
    if user.is_staff or is_ours(user.handle):
        raise AppError("staff", "You're on the Niamind team. Come off it first.", 422)
    await check_password(user, body.password, redis)
    changed = await rooms.out_of_all(db, user.id)
    slugs = await db.scalars(
        select(Space.slug).join(Room, Room.space_id == Space.id).where(Room.id.in_(changed))
    )
    spaces = list(slugs.unique())
    user.status, user.deletion_requested_at = UserStatus.PENDING_DELETION, datetime.now(UTC)
    await revoke_all(db, user)
    await db.commit()
    if changed:
        await live.room_changed(*changed, spaces=spaces)
    tasks.add_task(send_quietly, mailer, goodbye_mail(user))
    return GoesOut(goes_at=goes_at(user))


async def sweep_left(db: AsyncSession) -> int:
    """Accounts whose time to change their mind is over. One that was suspended meanwhile goes too: they asked."""
    before = datetime.now(UTC) - CHANGE_OF_MIND
    due = list(await db.scalars(select(User.id).where(User.deletion_requested_at < before)))
    gone = 0
    for who in due:
        try:
            await delete_account(db, who)
            gone += 1
        except Exception:  # the others still go; this one is tried again next round
            await db.rollback()
            log.exception("could not delete an account whose owner asked for it")
    return gone
