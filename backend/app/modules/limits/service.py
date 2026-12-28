"""Numbers the team can change from the app, each with a safe range. Until someone changes one, its default
comes from the server's settings (.env), so a fresh server behaves as before."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.errors import AppError
from app.modules.accounts.models import User
from app.modules.limits.models import AppLimit
from app.modules.teamlog import service as teamlog

Key = Literal["daily_uploads", "per_post", "space_photos", "album_photos", "space_people"]


@dataclass(frozen=True)
class Limit:
    key: Key
    label: str
    hint: str
    low: int
    high: int
    default: Callable[[Settings], int]


LIMITS: dict[Key, Limit] = {
    lim.key: lim
    for lim in (
        Limit(
            "daily_uploads",
            "Photos one person can upload in a day",
            "Counts every photo: posts, spaces and albums. Keeps a runaway phone or a spammer in check.",
            1,
            500,
            lambda s: s.media_daily_uploads,
        ),
        Limit("per_post", "Photos in one post", "", 1, 10, lambda s: s.media_max_per_post),
        Limit("space_photos", "Photos on a space", "", 1, 12, lambda s: s.space_photos_max),
        Limit("album_photos", "Photos in one album", "", 10, 5000, lambda s: s.album_max_photos),
        Limit("space_people", "People a new space needs", "", 1, 50, lambda s: s.space_people),
    )
}


async def get(db: AsyncSession, key: Key) -> int:
    lim = LIMITS[key]
    value = await db.scalar(select(AppLimit.value).where(AppLimit.key == key))
    if value is None:
        return lim.default(get_settings())
    return max(lim.low, min(lim.high, value))  # a range tightened later still holds


async def all_values(db: AsyncSession) -> dict[Key, int]:
    rows = dict((await db.execute(select(AppLimit.key, AppLimit.value))).all())
    s = get_settings()
    out: dict[Key, int] = {}
    for key, lim in LIMITS.items():
        v = rows.get(key)
        out[key] = lim.default(s) if v is None else max(lim.low, min(lim.high, v))
    return out


async def set_values(db: AsyncSession, by: User, values: dict[str, int]) -> None:
    for key, value in values.items():
        lim = LIMITS.get(key)  # type: ignore[call-overload]
        if lim is None:
            raise AppError("unknown_limit", f"There is no setting called {key}.", 422)
        if not lim.low <= value <= lim.high:
            raise AppError(
                "out_of_range",
                f"{lim.label}: pick a number from {lim.low} to {lim.high}.",
                422,
                {"key": key, "min": lim.low, "max": lim.high},
            )
    now = await all_values(db)
    for key, value in values.items():
        if now[LIMITS[key].key] != value:  # type: ignore[index]
            label = LIMITS[key].label  # type: ignore[index]
            label = label[0].lower() + label[1:]
            teamlog.note(db, by, f"changed {label} from {now[LIMITS[key].key]} to {value}")  # type: ignore[index]
        row = await db.get(AppLimit, key)
        if row is None:
            db.add(AppLimit(key=key, value=value, updated_by=by.id))
        else:
            row.value, row.updated_by = value, by.id
    await db.commit()
