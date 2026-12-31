"""A letter to someone who isn't on Niamind yet: it's opened from a link.

- One letter per link. It uses a stamp, works for LASTS, and can be taken back any time.
- Anyone with the link can read it, so the link is a long random code and the words only leave when they break the
  seal. Chat apps looking at the link for a preview get the writer's first name and nothing else.
- One person can join from it. They ask the writer to be friends, and what they write back waits for that yes.
- We can email the link once, if the writer types an address. The address isn't kept; someone who says "no more" is
  remembered only as a scrambled mark (`NoLetters`).
"""

import hashlib
import hmac
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Response
from pydantic import BaseModel, EmailStr, Field, StringConstraints
from sqlalchemy import ColumnElement, delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app import live
from app.config import get_settings
from app.errors import AppError, conflict, forbidden, not_found
from app.mail_look import Button, Small, write
from app.mailer import Mail, Mailer, get_mailer, send_quietly
from app.modules.accounts.deps import Client, ConfirmedUser, CurrentUser, Session
from app.modules.accounts.models import User, UserStatus
from app.modules.circle.models import FriendRequest, Letter, LetterLink, NoLetters
from app.modules.circle.schemas import LetterWords
from app.modules.circle.service import are_friends, stamps
from app.modules.emojis.schemas import EmojiOut
from app.modules.emojis.service import pictures_in
from app.modules.push import service as push
from app.modules.safety.models import Report
from app.modules.safety.rules import apart_ids
from app.modules.spaces.models import Space
from app.modules.spaces.service import get_open, is_member
from app.modules.updates import service as updates
from app.redis import Cache
from app.security import ratelimit

LASTS = timedelta(days=30)
DAY = 86_400
MADE_PER_DAY, EMAILS_PER_DAY, EMAILS_TO_ONE = 20, 5, 2
EMAILS_IN_ALL = 200  # a day, everyone's together: our sign-in codes go from the same address

router = APIRouter(tags=["circle"])


def _now() -> datetime:
    return datetime.now(UTC)


def first_name(user: User) -> str:
    return user.display_name.split()[0]


def url(link: LetterLink) -> str:
    return f"{get_settings().site_url}/letters/{link.code}"


class LinkIn(LetterWords):
    name: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=40, pattern=r"^[^\x00-\x1f\x7f<>]+$"
        ),
    ]
    space: str | None = Field(default=None, max_length=80)  # a space you're in, to invite them to


class LinkOut(BaseModel):
    id: uuid.UUID
    name: str
    url: str
    expires_at: datetime
    emailed: bool


class OpenedOut(BaseModel):
    """What the friend reads. Who wrote it is a first name: no handle, no face, no id."""

    writer: str
    name: str
    body: str
    paper: str
    style: str
    signature: str
    written_at: datetime
    space: str | None  # the name of the space they're invited to
    emojis: list[EmojiOut]  # the pictures of the ones in it: they have no account to ask with


class EmailIn(BaseModel):
    email: EmailStr = Field(max_length=254)


class TellIn(BaseModel):
    reason: Literal["unkind", "sexual", "spam", "danger", "underage", "other"]
    note: str = Field(default="", max_length=500)


class ClaimOut(BaseModel):
    to: uuid.UUID  # who to write back to
    space: str | None  # the space they're invited to


def _out(link: LetterLink) -> LinkOut:
    return LinkOut(
        id=link.id,
        name=link.name,
        url=url(link),
        expires_at=link.expires_at,
        emailed=link.emailed_at is not None,
    )


# ---------- the writer ----------


@router.post("/v1/letter-links", response_model=LinkOut, status_code=201)
async def make(body: LinkIn, db: Session, user: ConfirmedUser, redis: Cache) -> LinkOut:
    """Seal a letter for someone who isn't here yet, with an invite to a space you're in if you like. `no_stamps`."""
    space = await get_open(db, body.space) if body.space else None
    if space is not None and not await is_member(db, space.id, user.id):
        raise forbidden("Join this space first.")
    await ratelimit.enforce(redis, f"rl:letter-link:{user.id}", MADE_PER_DAY, DAY)
    # one at a time, so two sealed at once can't share a stamp
    await db.execute(select(User.id).where(User.id == user.id).with_for_update())
    if (await stamps(db, user)).left < 1:
        raise AppError("no_stamps", "You are out of stamps this week.", 409)
    now = _now()
    link = LetterLink(
        code=secrets.token_urlsafe(24),
        from_id=user.id,
        name=body.name,
        body=body.body,
        paper=body.paper,
        style=body.style,
        signature=body.signature,
        space_id=space.id if space else None,
        created_at=now,
        expires_at=now + LASTS,
    )
    db.add(link)
    await db.commit()
    return _out(link)


@router.get("/v1/letter-links", response_model=list[LinkOut])
async def mine(db: Session, user: CurrentUser) -> list[LinkOut]:
    """The ones that still work."""
    rows = await db.scalars(
        select(LetterLink)
        .where(LetterLink.from_id == user.id, *_works())
        .order_by(LetterLink.created_at.desc())
    )
    return [_out(r) for r in rows]


async def _my(db: AsyncSession, user: User, link_id: uuid.UUID) -> LetterLink:
    link = await db.scalar(
        select(LetterLink).where(LetterLink.id == link_id, LetterLink.from_id == user.id, *_works())
    )
    if link is None:
        raise not_found("That letter isn't there any more.")
    return link


@router.delete("/v1/letter-links/{link_id}", status_code=204)
async def take_back(link_id: uuid.UUID, db: Session, user: CurrentUser) -> Response:
    """The link stops at once. The stamp comes back if nobody opened it."""
    link = await _my(db, user, link_id)
    if link.opened_at is None:
        await db.delete(link)
    else:
        link.cancelled_at, link.body, link.signature = _now(), "", ""
    await db.commit()
    return Response(status_code=204)


def mark(email: str) -> str:
    """An address as something that can be recognised but not read back."""
    key = b"no-letters:" + get_settings().secret_key.encode()
    return hmac.new(key, email.strip().lower().encode(), hashlib.sha256).hexdigest()


def invite_mail(to: str, writer: str, link: LetterLink) -> Mail:
    """Says who wrote and nothing of what they said."""
    stop = f"{get_settings().site_url}/letters/no-more/{mark(to)}"
    mail = write(
        to,
        f"{writer} wrote you a letter",
        f"{writer} wrote you a letter",
        "It’s sealed and waiting for you. You don’t need an account to read it.",
        Button("Open the letter", url(link)),
        Small(f"{writer} asked us to send you this, once. We haven’t kept your address."),
        Small("Don’t want letters by email?", link="Don’t email me again", url=stop),
    )
    return Mail(mail.to, mail.subject, mail.body, mail.html, unsubscribe=stop)


@router.post("/v1/letter-links/{link_id}/email", status_code=204)
async def email_it(
    link_id: uuid.UUID,
    body: EmailIn,
    db: Session,
    user: ConfirmedUser,
    redis: Cache,
    tasks: BackgroundTasks,
    mailer: Annotated[Mailer, Depends(get_mailer)],
) -> Response:
    """Send the link by email, once. Someone who asked us not to just doesn't get it: the writer isn't told, and
    neither is anyone guessing addresses. `emailed_already`."""
    link = await _my(db, user, link_id)
    if link.emailed_at is not None:
        raise conflict("emailed_already", "We've emailed this one already.")
    who = mark(str(body.email))
    await ratelimit.enforce(redis, f"rl:letter-mail:{user.id}", EMAILS_PER_DAY, DAY)
    await ratelimit.enforce(redis, "rl:letter-mail:all", EMAILS_IN_ALL, DAY)
    link.emailed_at = _now()
    await db.commit()
    to_them = await ratelimit.count(redis, f"rl:letter-mail-to:{who}")
    if await db.get(NoLetters, who) is None and to_them < EMAILS_TO_ONE:
        await ratelimit.record_failure(redis, f"rl:letter-mail-to:{who}", DAY)  # counts it
        mail = invite_mail(str(body.email), first_name(user), link)
        tasks.add_task(send_quietly, mailer, mail)
    return Response(status_code=204)


async def no_more(db: AsyncSession, who: str) -> None:
    if await db.get(NoLetters, who) is None:
        db.add(NoLetters(mark=who))
        await db.commit()


# ---------- whoever has the link ----------


def _works() -> tuple[ColumnElement[bool], ...]:
    return (
        LetterLink.expires_at > _now(),
        LetterLink.cancelled_at.is_(None),
        LetterLink.taken_at.is_(None),
    )


async def find(db: AsyncSession, code: str) -> tuple[LetterLink, User] | None:
    """A link that still works, and who wrote it."""
    row = (
        await db.execute(
            select(LetterLink, User)
            .join(User, User.id == LetterLink.from_id)
            .where(LetterLink.code == code, User.status == UserStatus.ACTIVE, *_works())
        )
    ).first()
    return (row[0], row[1]) if row else None


async def _found(
    db: AsyncSession, redis: Cache, client: Client, code: str
) -> tuple[LetterLink, User]:
    await ratelimit.enforce(redis, f"rl:open-letter:{client.ip}", 60, 60)
    found = await find(db, code)
    if found is None:
        raise not_found("This letter isn't here any more.")
    return found


async def _space(db: AsyncSession, link: LetterLink) -> Space | None:
    space = await db.get(Space, link.space_id) if link.space_id else None
    return space if space is not None and space.status == "open" else None


async def _claimed(db: AsyncSession, link: LetterLink) -> ClaimOut:
    space = await _space(db, link)
    return ClaimOut(to=link.from_id, space=space.slug if space else None)


@router.post("/v1/open-letters/{code}", response_model=OpenedOut)
async def open_it(code: str, db: Session, redis: Cache, client: Client) -> OpenedOut:
    """Break the seal. No account needed, and as often as they like until it ends."""
    link, writer = await _found(db, redis, client, code)
    if link.opened_at is None:
        link.opened_at = _now()
        await db.commit()
    space = await _space(db, link)
    return OpenedOut(
        writer=first_name(writer),
        name=link.name,
        body=link.body,
        paper=link.paper,
        style=link.style,
        signature=link.signature,
        written_at=link.created_at,
        space=space.title if space else None,
        emojis=await pictures_in(db, link.body),
    )


@router.post("/v1/open-letters/{code}/report", status_code=204)
async def report(
    code: str,
    body: TellIn,
    db: Session,
    redis: Cache,
    client: Client,
    tasks: BackgroundTasks,
    mailer: Annotated[Mailer, Depends(get_mailer)],
) -> Response:
    """Tell the team, without an account. One open report a letter is enough."""
    from app.modules.safety import (
        service as safety,  # it knows about letters, so it loads on first use
    )

    link, writer = await _found(db, redis, client, code)
    await ratelimit.enforce(redis, f"rl:letter-report:{client.ip}", 10, DAY)
    seen = select(Report.id).where(
        Report.kind == "letter", Report.target_id == link.id, Report.status == "open"
    )
    if await db.scalar(seen.limit(1)) is None:
        db.add(
            Report(
                kind="letter",
                target_id=link.id,
                subject_id=writer.id,
                reason=body.reason,
                note=body.note,
                excerpt=link.body,
                place="A letter opened from a link",
            )
        )
        await db.commit()
        if body.reason == "danger":
            for to in await safety.team_emails(db):
                tasks.add_task(send_quietly, mailer, safety.danger_mail(to))
    return Response(status_code=204)


@router.post("/v1/open-letters/{code}/claim", response_model=ClaimOut)
async def claim(
    code: str, db: Session, user: CurrentUser, redis: Cache, client: Client
) -> ClaimOut:
    """You're in, and this letter was for you: it's yours to keep, and its writer is asked if you're who they wrote
    to. `yours`: you wrote it."""
    await ratelimit.enforce(redis, f"rl:open-letter:{client.ip}", 60, 60)
    link = await db.scalar(select(LetterLink).where(LetterLink.code == code).with_for_update())
    if link is not None and link.taken_by == user.id:  # again, on another phone
        return await _claimed(db, link)
    if link is not None and link.from_id == user.id:
        raise conflict("yours", "You wrote this one.")
    if link is None or await find(db, code) is None or link.from_id in await apart_ids(db, user.id):
        raise not_found("This letter isn't here any more.")
    now, writer = _now(), link.from_id
    link.taken_by, link.taken_at = user.id, now
    db.add(
        Letter(
            id=link.id,  # the same letter: a report about it before or after is about one thing
            from_id=writer,
            to_id=user.id,
            body=link.body,
            paper=link.paper,
            style=link.style,
            signature=link.signature,
            created_at=link.created_at,
            deliver_at=now,
            opened_at=now,
        )
    )
    between = select(FriendRequest.id).where(
        or_(
            (FriendRequest.from_id == user.id) & (FriendRequest.to_id == writer),
            (FriendRequest.from_id == writer) & (FriendRequest.to_id == user.id),
        )
    )
    if not await are_friends(db, user.id, writer) and await db.scalar(between) is None:
        asked = FriendRequest(from_id=user.id, to_id=writer, via="", by_letter=True)
        db.add(asked)
        await db.flush()
        push.later(db, writer, "friend_request", asked.id, user.display_name, now)
        updates.tell(
            db, writer, "friend_request", who=user.display_name, by=str(user.id), letter="link"
        )
    await db.commit()
    for p in (user.id, writer):
        await live.user_changed(p, "circle")
    return await _claimed(db, link)


async def sweep(db: AsyncSession) -> int:
    """Ended links go, words and all."""
    gone = await db.execute(delete(LetterLink).where(LetterLink.expires_at < _now()))
    await db.commit()
    return int(gone.rowcount or 0)  # type: ignore[attr-defined]
