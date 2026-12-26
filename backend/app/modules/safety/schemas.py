import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.modules.accounts.people import PersonOut

Kind = Literal["post", "comment", "message", "letter", "person", "emoji"]


class ReportIn(BaseModel):
    kind: Kind
    id: uuid.UUID
    reason: Literal["unkind", "sexual", "spam", "danger", "underage", "other"]
    note: str = Field(default="", max_length=500)

    @field_validator("note")
    @classmethod
    def _note(cls, v: str) -> str:
        return v.strip()


class SoundOut(BaseModel):
    secs: int
    url: str | None


class PictureOut(BaseModel):
    url: str
    width: int
    height: int


class ReportGroupOut(BaseModel):
    """One reported thing, for the team. Never who reported it."""

    kind: Kind
    id: uuid.UUID
    reasons: list[str]
    danger: bool
    count: int  # how many people reported it
    excerpt: str
    # our copies of what was reported, there even after the room closed or they deleted it
    voice: SoundOut | None = None
    pictures: list[PictureOut] = []
    gone: bool = False  # whoever wrote it has deleted it since
    place: str
    person: PersonOut | None  # who wrote it, or who was reported
    notes: list[str]
    held: bool  # out of sight until the team decides
    from_keeper: bool = (
        False  # the team only: someone who looks after a space they're in reported it
    )
    reporters: list[PersonOut] | None = (
        None  # the team only, so it can reach out; keepers never see it
    )
    first_at: datetime
    # only on the team's Handled list: what was decided, when, and what can still be undone
    status: str | None = None
    handled_at: datetime | None = None
    undo: Literal["put_back", "lift"] | None = None
