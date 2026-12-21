import re
import uuid
from datetime import date

from pydantic import BaseModel, Field, field_validator

from app.modules.accounts.people import PersonOut
from app.modules.media.schemas import MediaOut


def _tidy(v: str) -> str:
    return re.sub(r"\s+", " ", v).strip()


class AlbumPhotoOut(BaseModel):
    id: uuid.UUID
    photo: MediaOut
    words: str
    private: bool
    taken_on: date
    collections: list[uuid.UUID]
    pinned: bool = False  # shows first, in its own row
    hearted: bool  # your own heart
    # only ever filled in for the album's owner
    hearts: int | None = None
    new_hearts: int | None = None


class CollectionOut(BaseModel):
    id: uuid.UUID
    name: str
    shared: bool = False
    pinned: bool = False  # first on the shelf


class AlbumOut(BaseModel):
    owner: PersonOut
    mine: bool
    photos: list[AlbumPhotoOut]  # newest day first
    collections: list[CollectionOut]
    new_hearts: int | None = None  # owner only: hearts they have not looked at yet


class AddIn(BaseModel):
    media_id: uuid.UUID
    words: str = Field(default="", max_length=300)
    private: bool = True  # a new photo is just for you until you share it
    taken_on: date | None = None  # default: today
    collections: list[uuid.UUID] = Field(default_factory=list, max_length=20)

    @field_validator("words")
    @classmethod
    def _words(cls, v: str) -> str:
        return _tidy(v)


class EditIn(BaseModel):
    words: str | None = Field(default=None, max_length=300)
    private: bool | None = None
    taken_on: date | None = None
    collections: list[uuid.UUID] | None = Field(default=None, max_length=20)
    pinned: bool | None = None

    @field_validator("words")
    @classmethod
    def _words(cls, v: str | None) -> str | None:
        return None if v is None else _tidy(v)


class CollectionIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = _tidy(v)
        if not v:
            raise ValueError("Give it a name.")
        return v


class CollectionEditIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=40)
    # on: every photo in it is shared with friends (and ones added later); off: they are all just for you
    shared: bool | None = None
    pinned: bool | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = _tidy(v)
        if not v:
            raise ValueError("Give it a name.")
        return v


class HeartersOut(BaseModel):
    people: list[PersonOut]
