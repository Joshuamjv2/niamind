"""How one person looks to another: a name, a handle and a drawn avatar. Nothing else (no email, no counts)."""

import hashlib
import uuid
from typing import Any, Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.accounts.models import Profile, User

_BG = ["#F5C242", "#FBD8C4", "#E4DDF5", "#CBEAE4", "#9AD7FF", "#F3E6CF"]
_SKIN = ["#F2C9A5", "#D9A06F", "#B9774A", "#8D5524", "#5C3A1E"]
_HAIR = ["#1B1B1B", "#2B1B12", "#4A2F1C", "#C2410C", "#1B2240"]
_SHIRT = ["#E5533D", "#1F8A7D", "#7A5FC4", "#1B2240", "#F5C242", "#C2410C"]
_STYLES: list[Literal["short", "long", "bun", "curly"]] = ["short", "long", "bun", "curly"]


class AvatarOut(BaseModel):
    bg: str
    skin: str
    hair: str
    shirt: str
    hairStyle: Literal["short", "long", "bun", "curly"]  # noqa: N815 (the web app's field name)


class PersonOut(BaseModel):
    id: str
    name: str
    handle: str
    avatar: AvatarOut


def _pick(seq: list[Any], seed: bytes, i: int) -> Any:
    return seq[seed[i] % len(seq)]


def avatar_for(user_id: uuid.UUID, drawn: dict[str, Any] | None) -> AvatarOut:
    """The person's drawn avatar, or a steady default made from their id (the same every time)."""
    seed = hashlib.sha256(user_id.bytes).digest()
    d = drawn or {}
    try:
        style = _STYLES[int(d.get("style", seed[4])) % len(_STYLES)]
    except (TypeError, ValueError):
        style = "short"
    return AvatarOut(
        bg=str(d.get("bg") or _pick(_BG, seed, 0)),
        skin=str(d.get("skin") or _pick(_SKIN, seed, 1)),
        hair=str(d.get("hair") or _pick(_HAIR, seed, 2)),
        shirt=str(d.get("shirt") or _pick(_SHIRT, seed, 3)),
        hairStyle=style,
    )


def person_out(user: User, drawn: dict[str, Any] | None) -> PersonOut:
    return PersonOut(
        id=str(user.id),
        name=user.display_name,
        handle=f"@{user.handle}",
        avatar=avatar_for(user.id, drawn),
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
