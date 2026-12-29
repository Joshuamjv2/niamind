"""New spaces wait for the Niamind team: only their starter sees one until somebody says yes.

So does a new name for a space that is open: the old one stays up until the team says yes.
The team can switch this off, and then both happen straight away. Already waiting ones still get an answer.
"""

import uuid
from datetime import UTC, datetime
from typing import Literal

from sqlalchemy import delete, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, conflict
from app.mail_look import Button, app_url, write
from app.mailer import Mail
from app.modules.accounts.models import User, UserStatus
from app.modules.limits.models import AppLimit
from app.modules.push import service as push
from app.modules.safety.service import team_emails
from app.modules.spaces import gathering
from app.modules.spaces.models import Space, SpaceMember
from app.modules.spaces.service import get_by_slug, slugify
from app.modules.teamlog import service as teamlog
from app.modules.updates import service as updates
from app.modules.updates.models import Update

SETTING = "approve_spaces"
Reason = Literal["same", "name", "about", "not_for_us"]
REASONS: dict[str, str] = {
    "same": "There’s one like it",
    "name": "It needs a clearer name",
    "about": "Say more about it",
    "not_for_us": "It isn’t for Niamind",
}


async def is_on(db: AsyncSession) -> bool:
    return await db.scalar(select(AppLimit.value).where(AppLimit.key == SETTING)) != 0


async def switch(db: AsyncSession, by: User, on: bool) -> None:
    if await is_on(db) == on:
        return
    row = await db.get(AppLimit, SETTING)
    if row is None:
        db.add(AppLimit(key=SETTING, value=int(on), updated_by=by.id))
    else:
        row.value, row.updated_by = int(on), by.id
    teamlog.note(db, by, f"turned {'on' if on else 'off'} approving new spaces")
    await db.commit()


async def ask(db: AsyncSession, space: Space, starter: User) -> list[Mail]:
    """Tell the team there's one waiting. Saved with the caller's own changes; the emails are theirs to send."""
    team = await db.scalars(
        select(User.id).where(User.is_staff.is_(True), User.status == UserStatus.ACTIVE)
    )
    await _asked_no_more(db, space)
    for person in list(team):
        updates.tell(
            db,
            person,
            "space_asked",
            who=starter.display_name,
            space=space.slug,
            title=space.title,
        )
    return [asked_mail(to, starter.display_name, space.title) for to in await team_emails(db)]


async def _asked_no_more(db: AsyncSession, space: Space) -> None:
    """Answered (or gone): it leaves everyone's bell."""
    await db.execute(
        delete(Update).where(
            Update.kind == "space_asked", Update.data["space"].astext == space.slug
        )
    )


async def send_again(db: AsyncSession, starter: User, slug: str) -> list[Mail]:
    space = await get_by_slug(db, slug)
    if space.created_by != starter.id:
        raise AppError("not_yours", "Only the person who started this space can send it.", 403)
    if space.status != "declined":
        raise conflict("already_sent", "It’s already with us.")
    space.no_reason, space.no_words = None, ""
    space.asked_at = datetime.now(UTC)
    if starter.acts_as_staff or not await is_on(db):
        await _open(db, space, by=starter.id)
        mails = []
    else:
        space.status = "waiting"
        mails = await ask(db, space, starter)
    await db.commit()
    return mails


async def _waiting(db: AsyncSession, slug: str) -> Space:
    space = await get_by_slug(db, slug)
    if space.status == "open":
        raise conflict("already_open", "It’s open already.")
    return space


async def _open(db: AsyncSession, space: Space, by: uuid.UUID | None = None) -> None:
    """From here on people can find it. Everyone already in it hears, except whoever opened it."""
    await _asked_no_more(db, space)
    # renamed while it waited: its address follows, now that nobody has it yet
    slug = slugify(space.title)
    if (
        slug != space.slug
        and len(slug) >= 2
        and not await db.scalar(select(exists().where(Space.slug == slug)))
    ):
        space.slug = slug
    space.status, space.opened_at = "open", datetime.now(UTC)
    space.no_reason, space.no_words = None, ""
    await gathering.starts(db, space)
    for person in list(
        await db.scalars(select(SpaceMember.user_id).where(SpaceMember.space_id == space.id))
    ):
        if person != by:
            updates.tell(
                db,
                person,
                "space_opened",
                space=space.slug,
                title=space.title,
                gathering=space.gathering or None,
            )
            if not space.gathering:
                push.later(db, person, "space_opened", space.id, space.title, space.opened_at)


async def ask_name(db: AsyncSession, space: Space, by: uuid.UUID, title: str) -> None:
    """A new name for an open space: kept aside, and on the team's bell. The caller commits."""
    await name_settled(db, space)
    space.new_title, space.new_title_by, space.new_title_at = title, by, datetime.now(UTC)
    who = await db.get(User, by)
    for person in list(
        await db.scalars(
            select(User.id).where(User.is_staff.is_(True), User.status == UserStatus.ACTIVE)
        )
    ):
        updates.tell(
            db,
            person,
            "space_name_asked",
            who=who.display_name if who else None,
            space=space.slug,
            title=space.title,
            name=title,
        )


async def name_settled(db: AsyncSession, space: Space) -> None:
    """Nothing waits any more: answered, taken back, or asked again."""
    if space.new_title is None:
        return
    space.new_title = space.new_title_by = space.new_title_at = None
    await db.execute(
        delete(Update).where(
            Update.kind == "space_name_asked", Update.data["space"].astext == space.slug
        )
    )


async def answer_name(db: AsyncSession, by: User, slug: str, yes: bool, name: str) -> None:
    """The team's yes or no to a new name. `name` is the one they saw, in case it changed meanwhile."""
    space = await get_by_slug(db, slug)
    if space.new_title is None or space.new_title != name:
        raise conflict("name_changed", "That name isn’t waiting any more.")
    old, asker = space.title, space.new_title_by
    if yes:
        if await db.scalar(
            select(exists().where(func.lower(Space.title) == name.lower(), Space.id != space.id))
        ):
            raise conflict("title_taken", "There is already a space with that name.")
        if space.initial == old[:1].upper():
            space.initial = name[:1].upper()
        space.title = name
    await name_settled(db, space)
    if asker != by.id:
        updates.tell(
            db,
            asker,
            "space_renamed" if yes else "space_name_no",
            space=space.slug,
            title=old,
            name=name,
        )
    teamlog.note(
        db,
        by,
        f"{'approved' if yes else 'said no to'} the name {teamlog.named(name)}",
        place=old,
    )
    await db.commit()


async def approve(db: AsyncSession, by: User, slug: str) -> Mail | None:
    space = await _waiting(db, slug)
    await _open(db, space, by=by.id)
    teamlog.note(db, by, f"approved the space {teamlog.named(space.title)}")
    starter = await db.get(User, space.created_by) if space.created_by else None
    await db.commit()
    if starter is None or starter.id == by.id:
        return None
    return open_mail(starter.email, starter.display_name, space.title, space.slug)


async def say_no(db: AsyncSession, by: User, slug: str, reason: Reason, words: str) -> Mail | None:
    space = await _waiting(db, slug)
    space.status, space.no_reason, space.no_words = "declined", reason, words
    await _asked_no_more(db, space)
    updates.tell(
        db, space.created_by, "space_declined", space=space.slug, title=space.title, reason=reason
    )
    teamlog.note(db, by, f"said no to the space {teamlog.named(space.title)}")
    starter = await db.get(User, space.created_by) if space.created_by else None
    await db.commit()
    if starter is None:
        return None
    return no_mail(starter.email, starter.display_name, space.title, reason, words)


def asked_mail(to: str, who: str, title: str) -> Mail:
    return write(
        to,
        f"Niamind: {who} wants to start {title}",
        f"{who} wants to start {title}",
        "It’s waiting for someone on the team to have a look.",
        Button("Have a look", app_url("/team/approve")),
    )


def open_mail(to: str, name: str, title: str, slug: str) -> Mail:
    return write(
        to,
        f"{title} is open",
        f"{title} is open",
        "Your space is ready. People can find it and join from now on, so say the first thing and invite a few friends.",
        Button(f"Go to {title}", app_url(f"/space/{slug}")),
        hi=name.split(" ")[0] if name else "there",
        sign="The Niamind team",
    )


def no_mail(to: str, name: str, title: str, reason: str, words: str) -> Mail:
    why = REASONS[reason] + "."
    return write(
        to,
        f"About your space, {title}",
        f"{title} isn’t open yet",
        "Thank you for starting it. We had a look and can’t open it as it is.",
        f"{why} {words}".strip(),
        "You can change it and send it to us again.",
        Button("See your space", app_url("/spaces")),
        hi=name.split(" ")[0] if name else "there",
        sign="The Niamind team",
    )
