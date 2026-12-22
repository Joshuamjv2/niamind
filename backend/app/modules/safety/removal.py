"""The team finding someone, suspending them, or deleting their account.

When an account is deleted, everything that is theirs goes with it: posts, comments, photos (the files too), letters, friendships, album,
the spaces they were in. Spaces they started stay, without them. Reports about them are closed as removed.
Team members can't be deleted from here: take them off the team first.
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.modules.accounts.deps import Session, StaffUser
from app.modules.accounts.models import User, UserStatus
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.journal import service as journal
from app.modules.media.service import purge_user_media
from app.modules.media.storage import get_storage
from app.modules.posts.models import Post
from app.modules.safety.models import Report
from app.modules.spaces.models import SpaceMember
from app.modules.teamlog import service as teamlog
from app.modules.voice import service as voice
from app.modules.voice.models import VoiceNote

people_admin = APIRouter(prefix="/v1/admin/people", tags=["admin"])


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
    db: Session, _: StaffUser, q: str = Query(min_length=2, max_length=40)
) -> list[AccountOut]:
    """People whose name or handle starts with this (or has a word that does)."""
    t = q.strip().lstrip("@").lower()
    if len(t) < 2:
        return []
    name = func.lower(User.display_name)
    users = list(
        await db.scalars(
            select(User)
            .where(
                or_(
                    User.handle.startswith(t, autoescape=True),
                    name.startswith(t, autoescape=True),
                    name.contains(f" {t}", autoescape=True),
                )
            )
            .order_by(User.handle != t, User.handle)
            .limit(10)
        )
    )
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
        )
        .tuples()
        .all()
    )
    spaces = dict(
        (
            await db.execute(
                select(SpaceMember.user_id, func.count())
                .where(SpaceMember.user_id.in_(ids))
                .group_by(SpaceMember.user_id)
            )
        )
        .tuples()
        .all()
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
        person.status = UserStatus.ACTIVE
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
    await db.execute(delete(User).where(User.id == who))
    await db.commit()
    await voice.forget(files)
    await journal.forget(locked)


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
