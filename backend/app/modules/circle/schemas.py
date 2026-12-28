import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.modules.accounts.people import PersonOut

Relation = Literal["me", "friends", "asked", "asking", "none"]


class SpaceRefOut(BaseModel):
    slug: str
    title: str


class RequestOut(BaseModel):
    id: uuid.UUID
    person: PersonOut
    via: str
    spaces: list[SpaceRefOut] = []  # every open space you are both in now
    by_letter: bool = False  # they joined from a letter you wrote them


class CircleOut(BaseModel):
    friends: list[PersonOut]
    requests: list[RequestOut]  # people asking you
    asked: list[PersonOut]  # people you asked, still waiting
    write_back: list[
        uuid.UUID
    ] = []  # of those, whose letter brought you here: you can write already


class AskIn(BaseModel):
    to: uuid.UUID


class AskOut(BaseModel):
    relation: Relation


class PersonCardOut(BaseModel):
    person: PersonOut
    relation: Relation
    request_id: uuid.UUID | None  # set when they are asking you
    shared: list[str]  # names of spaces you are both in
    bio: str = ""  # their few words about themselves
    link: str = ""
    email: str | None = None  # for Niamind's owner only; left out for everyone else


class LetterWords(BaseModel):
    body: str = Field(min_length=1, max_length=1500)
    paper: Literal["cream", "sky", "blush", "sage"] = "cream"
    style: Literal["hand", "lined", "plain"] = "hand"
    signature: str = Field(default="", max_length=20000, pattern=r"^[MLQCZmlqcz0-9 .,\-]*$")

    @field_validator("body")
    @classmethod
    def _b(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("A letter needs some words.")
        return v


class LetterIn(LetterWords):
    to: uuid.UUID


class LetterOut(BaseModel):
    id: uuid.UUID
    dir: Literal["in", "out"]
    person: PersonOut
    body: str
    paper: str
    style: str
    signature: str
    deliver_at: datetime
    status: Literal["sealed", "held", "delivered", "returned"]
    opened: bool


class SentOut(BaseModel):
    id: uuid.UUID
    deliver_at: datetime
    held: bool = False  # it waits until they say yes to being friends


class StampsOut(BaseModel):
    left: int
    per_week: int
    resets_at: datetime
