"""The team finding someone, suspending them, or deleting their account.

When an account is deleted, everything that is theirs goes with it: posts, comments, photos (the files too), letters, friendships, album,
the spaces they were in. Spaces they started stay, without them. Reports about them are closed as removed.
Team members can't be deleted from here: take them off the team first.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel
from sqlalchemy import delete, exists, func, or_, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.modules.accounts.deps import Session, StaffUser
from app.modules.accounts.models import RefreshToken, User, UserStatus
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.circle.models import Friendship, Letter, LetterLink
from app.modules.journal import service as journal
from app.modules.journal.models import Journal, JournalCopy, JournalEntry, JournalItem
from app.modules.media.models import Media
from app.modules.media.service import purge_user_media
from app.modules.media.storage import get_storage
from app.modules.posts.models import Comment, Post
from app.modules.safety.models import Report
from app.modules.spaces.models import Space, SpaceMember
from app.modules.teamlog import service as teamlog
from app.modules.updates import service as updates
from app.modules.voice import service as voice
from app.modules.voice.models import VoiceNote
from app.security.passwords import is_ours

people_admin = APIRouter(prefix="/v1/admin/people", tags=["admin"])


PAGE = 40
UNCONFIRMED_FOR = timedelta(days=30)


class AccountOut(BaseModel):
    person: PersonOut
    joined: datetime
    posts: int
    spaces: int
    reports: int  # things of theirs that were reported
    upheld: int  # of those, how many the team or a keeper took down
    on_team: bool
    suspended: bool


async def _by_handle(db: AsyncSession, handle: str) -> User:
    user = await db.scalar(select(User).where(User.handle == handle.strip().lstrip("@").lower()))
    if user is None:
        raise not_found("Nobody has that handle.")
    return user


@people_admin.get("", response_model=list[AccountOut])
async def find(
    db: Session,
    _: StaffUser,
    q: str = Query(default="", max_length=40),
    show: Literal["everyone", "reported", "suspended"] = "everyone",
    after: uuid.UUID | None = None,
) -> list[AccountOut]:
    """Everyone, newest first, PAGE at a time (`after`: the last one you have). Or those whose name or handle
    starts with `q` (or has a word that does)."""
    t = q.strip().lstrip("@").lower()
    query = select(User).limit(PAGE)
    if t:
        name = func.lower(User.display_name)
        query = query.where(
            or_(
                User.handle.startswith(t, autoescape=True),
                name.startswith(t, autoescape=True),
                name.contains(f" {t}", autoescape=True),
            )
        ).order_by(User.handle != t)
    if show == "suspended":
        query = query.where(User.status == UserStatus.SUSPENDED)
    elif show == "reported":
        query = query.where(exists().where(Report.subject_id == User.id))
    last = await db.get(User, after) if after else None
    if last is not None:
        query = query.where(tuple_(User.created_at, User.id) < tuple_(last.created_at, last.id))
    users = list(await db.scalars(query.order_by(User.created_at.desc(), User.id.desc())))
    ids = [u.id for u in users]
    people = await people_by_id(db, set(ids))

    things = select(Report.subject_id, Report.kind, Report.target_id, Report.status).distinct()
    reported: dict[uuid.UUID, set[tuple[str, uuid.UUID]]] = {}
    upheld: dict[uuid.UUID, set[tuple[str, uuid.UUID]]] = {}
    for who, kind, target, status in await db.execute(things.where(Report.subject_id.in_(ids))):
        if who is None:
            continue
        reported.setdefault(who, set()).add((kind, target))
        if status in ("removed", "suspended"):
            upheld.setdefault(who, set()).add((kind, target))
    posts = dict(
        (
            await db.execute(
                select(Post.author_id, func.count())
                .where(Post.author_id.in_(ids), Post.removed_at.is_(None))
                .group_by(Post.author_id)
            )
        ).all()
    )
    spaces = dict(
        (
            await db.execute(
                select(SpaceMember.user_id, func.count())
                .where(SpaceMember.user_id.in_(ids))
                .group_by(SpaceMember.user_id)
            )
        ).all()
    )
    return [
        AccountOut(
            person=people[u.id],
            joined=u.created_at,
            posts=posts.get(u.id, 0),
            spaces=spaces.get(u.id, 0),
            reports=len(reported.get(u.id, ())),
            upheld=len(upheld.get(u.id, ())),
            on_team=u.is_staff,
            suspended=u.status == UserStatus.SUSPENDED,
        )
        for u in users
        if u.id in people
    ]


@people_admin.post("/{handle}/suspend", status_code=204)
async def suspend(handle: str, db: Session, user: StaffUser) -> Response:
    """Sign them out everywhere and keep them out, until it's lifted."""
    person = await _by_handle(db, handle)
    if person.is_staff or person.id == user.id:
        raise AppError("staff", "Someone on the team can't be suspended.", 422)
    if person.status != UserStatus.SUSPENDED:
        person.status = UserStatus.SUSPENDED
        person.token_version += 1
        teamlog.note(db, user, "suspended {person}", person=person.id)
        await db.commit()
    return Response(status_code=204)


@people_admin.post("/{handle}/lift", status_code=204)
async def lift(handle: str, db: Session, user: StaffUser) -> Response:
    """They can sign in again."""
    person = await _by_handle(db, handle)
    if person.status == UserStatus.SUSPENDED:
        # they may have asked for it to be deleted before that
        asked = person.deletion_requested_at is not None
        person.status = UserStatus.PENDING_DELETION if asked else UserStatus.ACTIVE
        await db.execute(
            update(Report)
            .where(Report.subject_id == person.id, Report.status == "suspended")
            .values(status="kept", handled_at=datetime.now(UTC))
        )
        teamlog.note(db, user, "lifted the suspension of {person}", person=person.id)
        await db.commit()
    return Response(status_code=204)


async def delete_account(db: AsyncSession, who: uuid.UUID) -> None:
    """Delete the account and everything that is theirs. Photos' files first, then the rows."""
    storage = get_storage()
    if storage is not None:
        await purge_user_media(db, storage, who)
    # recordings on their posts, and the locked copy of their journal if they kept one
    files = list(await db.scalars(select(VoiceNote.key).where(VoiceNote.owner_id == who)))
    locked = await journal.files_of(db, who)
    await db.execute(
        update(Report)
        .where(Report.subject_id == who, Report.status == "open")
        .values(status="removed", handled_at=datetime.now(UTC))
    )
    await updates.forget_person(db, who)
    await db.execute(delete(User).where(User.id == who))
    await db.commit()
    await voice.forget(files)
    await journal.forget(locked)


async def sweep_unconfirmed(db: AsyncSession) -> int:
    """Accounts whose email was never confirmed (bots, mostly) give their handle back after UNCONFIRMED_FOR.
    Only empty ones nobody uses any more: nothing written, nobody they know, no space started, no journal."""
    before = datetime.now(UTC) - UNCONFIRMED_FOR
    theirs = [
        column == User.id
        for column in (
            Journal.user_id,
            JournalEntry.user_id,
            JournalCopy.user_id,
            JournalItem.user_id,
            Post.author_id,
            Comment.author_id,
            Letter.from_id,
            Letter.to_id,
            LetterLink.from_id,
            Friendship.user_a,
            Friendship.user_b,
            Media.owner_id,
            Space.created_by,
        )
    ]
    found = await db.execute(
        select(User.id, User.handle)
        .where(
            User.email_verified_at.is_(None),
            User.is_staff.is_(False),
            User.status == UserStatus.ACTIVE,  # a suspended one stays, so it can't start again
            User.created_at < before,
            ~exists().where(RefreshToken.user_id == User.id, RefreshToken.created_at > before),
            *(~exists().where(t) for t in theirs),
        )
        .limit(200)  # the rest next round
    )
    ids = [i for i, handle in found if not is_ours(handle)]
    for who in ids:
        await delete_account(db, who)
    return len(ids)


@people_admin.delete("/{handle}", status_code=204)
async def remove(handle: str, db: Session, user: StaffUser) -> Response:
    person = await _by_handle(db, handle)
    if person.is_staff or person.id == user.id:
        raise AppError(
            "staff", "Someone on the team can't be deleted. Take them off the team first.", 422
        )
    # the one place a handle stays behind: without it, nobody could tell which account the team deleted
    teamlog.note(db, user, f"deleted the account @{person.handle}")
    await delete_account(db, person.id)
    return Response(status_code=204)
