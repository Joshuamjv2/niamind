import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class SpaceOut(BaseModel):
    """A space as the app shows it. `id` is the slug. No member counts, except a forming space's progress."""

    id: str
    title: str
    initial: str
    colour: str
    about: str
    status: Literal["open", "forming"]
    joined: bool
    mine: bool = False
    members: int | None = None
    min_members: int | None = None
    live: bool = False
    fresh: bool = False


class CreateSpaceIn(BaseModel):
    title: str = Field(min_length=1, max_length=40)
    about: str = Field(default="", max_length=140)
    colour: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")

    @field_validator("title", "about")
    @classmethod
    def _tidy(cls, v: str) -> str:
        return re.sub(r"\s+", " ", v).strip()


class JoinOut(BaseModel):
    status: Literal["open", "forming"]


class CreatedOut(BaseModel):
    id: str
