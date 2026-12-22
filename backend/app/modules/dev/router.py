"""Knobs for trying things locally: how letters travel, and stamps. Gone (404) when APP_ENV=production.

Changes last until the API restarts; put them in .env to keep them.
"""

import re
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import or_, update

from app.config import get_settings
from app.errors import not_found
from app.modules.accounts.deps import CurrentUser, Session
from app.modules.circle.models import Letter
from app.modules.updates.models import Update


def _development_only() -> None:
    if get_settings().app_env == "production":
        raise not_found("Not here.")


router = APIRouter(
    prefix="/v1/dev", tags=["development"], dependencies=[Depends(_development_only)]
)

Mode = Literal["post", "minutes", "now"]


class LetterKnobs(BaseModel):
    mode: Mode  # post: at the post times · minutes: a fixed wait · now: straight away
    post_times: list[str] = Field(min_length=1, max_length=6)  # "HH:MM", in the reader's time zone
    delay_minutes: int = Field(ge=1, le=1440)
    stamps_per_week: int = Field(ge=1, le=500)

    @field_validator("post_times")
    @classmethod
    def _times(cls, v: list[str]) -> list[str]:
        for t in v:
            if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", t):
                raise ValueError("Times look like 08:00 or 17:30.")
        return sorted(set(v))


def _read() -> LetterKnobs:
    s = get_settings()
    mode: Mode = "now" if s.letters_deliver_now else "minutes" if s.letter_delay_minutes else "post"
    return LetterKnobs(
        mode=mode,
        post_times=[t.strip() for t in s.letter_post_times.split(",") if t.strip()],
        delay_minutes=s.letter_delay_minutes or 5,
        stamps_per_week=s.stamps_per_week,
    )


@router.get("/letters", response_model=LetterKnobs)
async def letters(user: CurrentUser) -> LetterKnobs:
    return _read()


@router.put("/letters", response_model=LetterKnobs)
async def set_letters(body: LetterKnobs, user: CurrentUser) -> LetterKnobs:
    """Applies to letters sealed from now on. Until the API restarts."""
    s = get_settings()
    s.letters_deliver_now = body.mode == "now"
    s.letter_delay_minutes = body.delay_minutes if body.mode == "minutes" else 0
    s.letter_post_times = ",".join(body.post_times)
    s.stamps_per_week = body.stamps_per_week
    return _read()


class Delivered(BaseModel):
    delivered: int


@router.post("/letters/deliver", response_model=Delivered)
async def deliver_now(db: Session, user: CurrentUser) -> Delivered:
    """Everything still on its way to or from you arrives now."""
    now = datetime.now(UTC)
    r = await db.execute(
        update(Letter)
        .where(or_(Letter.from_id == user.id, Letter.to_id == user.id), Letter.deliver_at > now)
        .values(deliver_at=now)
    )
    # and what the bell says about them
    await db.execute(
        update(Update)
        .where(Update.user_id == user.id, Update.created_at > now)
        .values(created_at=now)
    )
    await db.commit()
    return Delivered(delivered=r.rowcount or 0)  # type: ignore[attr-defined]
