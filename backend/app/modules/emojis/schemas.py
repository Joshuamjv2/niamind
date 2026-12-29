import uuid
from typing import Annotated

from pydantic import AfterValidator, BaseModel, Field

from app.modules.emojis.words import tidy_name


def _name(v: str) -> str:
    name = tidy_name(v)
    if not name:
        raise ValueError("Use letters or numbers in the name.")
    return name


Name = Annotated[str, AfterValidator(_name)]


class EmojiOut(BaseModel):
    id: uuid.UUID
    code: str
    name: str  # yours for it if it's in your library, else its maker's
    url: str
    mine: bool  # you made it
    saved: bool  # it's in your library


class LibraryOut(BaseModel):
    emojis: list[EmojiOut]  # newest first
    names: dict[str, str]  # your names for the usual ones
    most: int  # how many a library holds


class MakeIn(BaseModel):
    media_id: uuid.UUID
    name: Name


class NameIn(BaseModel):
    name: Name


class SendIn(BaseModel):
    to: list[uuid.UUID] = Field(min_length=1, max_length=10)


class SentToOut(BaseModel):
    people: list[uuid.UUID]


class UsualNameIn(BaseModel):
    emoji: str
    name: str = ""  # empty: back to its usual name
