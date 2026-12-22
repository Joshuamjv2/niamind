"""How one person looks to another: a name, a handle and a drawn avatar. Nothing else (no email, no counts)."""

import uuid
from typing import Any

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.accounts.avatar import AvatarOut, resolve
from app.modules.accounts.models import Profile, User
from app.security.passwords import is_ours


class PersonOut(BaseModel):
    id: str
    name: str
    handle: str
    avatar: AvatarOut


def avatar_for(user_id: uuid.UUID, drawn: dict[str, Any] | None) -> AvatarOut:
    """The face they made, or their plain face (the same every time) until they make one."""
    return resolve(user_id, drawn)


def person_out(user: User, drawn: dict[str, Any] | None) -> PersonOut:
    return PersonOut(
        id=str(user.id),
        name=user.display_name,
        handle=f"@{user.handle}",
        avatar=avatar_for(user.id, drawn).model_copy(update={"ours": is_ours(user.handle)}),
    )


async def people_by_id(db: AsyncSession, ids: set[uuid.UUID]) -> dict[uuid.UUID, PersonOut]:
    """Load several people in one query."""
    if not ids:
        return {}
    rows = await db.execute(
        select(User, Profile.avatar_drawn)
        .outerjoin(Profile, Profile.user_id == User.id)
        .where(User.id.in_(ids))
    )
    return {u.id: person_out(u, drawn) for u, drawn in rows.all()}
