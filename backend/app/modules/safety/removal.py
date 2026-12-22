"""The team deleting someone's account, found by handle (or from a report about them).

Everything that is theirs goes with it: posts, comments, photos (the files too), letters, friendships, album,
the spaces they were in. Spaces they started stay, without them. Reports about them are closed as removed.
Team members can't be deleted from here: take them off the team first.
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Response
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError, not_found
from app.modules.accounts.deps import Session, StaffUser
from app.modules.accounts.models import User
from app.modules.accounts.people import PersonOut, people_by_id
from app.modules.journal import service as journal
from app.modules.media.service import purge_user_media
from app.modules.media.storage import get_storage
from app.modules.posts.models import Post
from app.modules.safety.models import Report
from app.modules.teamlog import service as teamlog
from app.modules.voice import service as voice
from app.modules.voice.models import VoiceNote

people_admin = APIRouter(prefix="/v1/admin/people", tags=["admin"])


class AccountOut(BaseModel):
    person: PersonOut
    joined: datetime
    posts: int
    on_team: bool


async def _by_handle(db: AsyncSession, handle: str) -> User:
    user = await db.scalar(select(User).where(User.handle == handle.strip().lstrip("@").lower()))
    if user is None:
        raise not_found("Nobody has that handle.")
    return user


@people_admin.get("/{handle}", response_model=AccountOut)
async def find(handle: str, db: Session, _: StaffUser) -> AccountOut:
    user = await _by_handle(db, handle)
    posts = await db.scalar(select(func.count()).where(Post.author_id == user.id)) or 0
    return AccountOut(
        person=(await people_by_id(db, {user.id}))[user.id],
        joined=user.created_at,
        posts=posts,
        on_team=user.is_staff,
    )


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
