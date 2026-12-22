import builtins
import re
import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.modules.accounts.people import PersonOut
from app.modules.media.schemas import MediaOut

MOODS = ("Tired", "Hopeful", "Anxious", "Proud", "Heavy", "Okay")
HEX = r"^#[0-9A-Fa-f]{6}$"


def _tidy(v: str) -> str:
    return re.sub(r"[ \t]+", " ", v).strip()


class WordsStyle(BaseModel):
    bg: str = Field(pattern=r"^(#[0-9A-Fa-f]{6}|paper|none)$")
    fg: str | None = Field(default=None, pattern=HEX)
    font: Literal["hand", "plain", "display"] = "plain"
    size: Literal["big", "small"] = "small"
    align: Literal["center", "left"] = "left"


class ListBody(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    items: list[str] = Field(min_length=1, max_length=12)

    @field_validator("title")
    @classmethod
    def _t(cls, v: str) -> str:
        return _tidy(v)

    @field_validator("items")
    @classmethod
    def _items(cls, v: list[str]) -> list[str]:
        items = [_tidy(x) for x in v if _tidy(x)]
        if not items or any(len(x) > 120 for x in items):
            raise ValueError("Between 1 and 12 items, each up to 120 characters.")
        return items


class VoiceRef(BaseModel):
    """A voice note's reference and length. `device:` notes stay on the phone that made them."""

    ref: str = Field(pattern=r"^(device|media):[A-Za-z0-9-]{1,64}$")
    secs: int = Field(ge=1, le=60)
    url: str | None = None  # where to play it (set by the server)


class NewPostIn(BaseModel):
    space_id: str = Field(min_length=2, max_length=40)
    kind: Literal["words", "list", "voice"]
    text: str = Field(default="", max_length=2000)
    words: WordsStyle | None = None
    list: ListBody | None = None
    voice: VoiceRef | None = None
    # the moods the app offers (Happy … Low), and the older ones posts may still carry
    mood: (
        Literal["Happy", "Tired", "Hopeful", "Proud", "Restless", "Low", "Anxious", "Heavy", "Okay"]
        | None
    ) = None
    # photos uploaded through /v1/media, in the order to show them. Words and recordings.
    photos: builtins.list[uuid.UUID] = Field(default_factory=builtins.list, max_length=10)
    comments_off: bool = False

    @field_validator("text")
    @classmethod
    def _text(cls, v: str) -> str:
        return v.strip()

    @model_validator(mode="after")
    def _shape(self) -> "NewPostIn":
        if self.kind == "words" and not self.text and not self.photos:
            raise ValueError("Add some words or a photo.")
        if self.photos and self.kind == "list":
            raise ValueError("Photos go with words or recordings.")
        if self.kind == "list" and self.list is None:
            raise ValueError("A list needs a title and items.")
        if self.kind == "voice":
            if self.voice is None:
                raise ValueError("A recording needs its voice note.")
            if len(self.text) > 280:
                raise ValueError("A line about a recording is up to 280 characters.")
        return self


class PostOut(BaseModel):
    id: uuid.UUID
    space_id: str
    author: PersonOut
    kind: str
    text: str
    words: WordsStyle | None
    list: ListBody | None
    voice: VoiceRef | None
    photos: builtins.list[MediaOut] = []
    mood: str | None
    mine: bool
    private: bool
    liked: bool
    kept: bool = False  # in your kept posts (only you know)
    comment_count: int
    # how many hearts: only ever filled in for the post's author, null for everyone else
    like_count: int | None = None
    comments_off: bool = False
    pinned: bool = False  # first on its author's profile
    # you may share it outside Niamind (its link and picture)
    can_share: bool = False
    # the author's sharing choices and how many people shared it: only ever filled in for the author
    share_open: bool | None = None
    share_named: bool | None = None
    shared: bool | None = None  # its shared page is up
    share_count: int | None = None
    created_at: datetime


class MyPostOut(PostOut):
    likers: list[PersonOut]
    new_likes: int
    new_comments: int


class CommentIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    parent: uuid.UUID | None = None

    @field_validator("text")
    @classmethod
    def _text(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Write something first.")
        return v


class CommentOut(BaseModel):
    id: uuid.UUID
    post_id: uuid.UUID
    author: PersonOut
    text: str
    parent: uuid.UUID | None
    created_at: datetime
    liked: bool = False
    # only the comment's author gets a number; everyone else sees just their own heart
    like_count: int | None = None


class ThreadOut(BaseModel):
    comments: list[CommentOut]


class PostSettingsIn(BaseModel):
    """Your post's switches. Send only the ones that change."""

    private: bool | None = None
    comments_off: bool | None = None
    share_open: bool | None = None  # others may share it outside Niamind
    pinned: bool | None = None  # to the top of your profile (two at most)


class ShareIn(BaseModel):
    named: bool | None = (
        None  # your own post: show your name on the shared page (others can't choose)
    )


class ShareOut(BaseModel):
    url: str  # the page people open
    image: str  # its picture


class CreatedOut(BaseModel):
    id: uuid.UUID


Line = Literal["thought", "helped", "smile"]


class SendIn(BaseModel):
    """Who in your circle to send it to, with a ready line if you like."""

    to: list[uuid.UUID] = Field(min_length=1, max_length=10)
    line: Line | None = None


class SentToOut(BaseModel):
    people: list[uuid.UUID]


class SentOut(BaseModel):
    id: uuid.UUID
    sender: PersonOut
    line: str | None
    at: datetime


class SentPostOut(SentOut):
    space_title: str
    inside: bool  # you're in its space, so you see it as you would there
    post: PostOut
