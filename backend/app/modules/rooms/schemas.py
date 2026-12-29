import re
import uuid
from datetime import datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, Field, field_validator, model_validator

from app.modules.accounts.people import PersonOut
from app.modules.posts.schemas import VoiceRef

TOPIC_MAX = 500
CAP_MIN, CAP_MAX = 2, 30  # two people is a room too: meet in a context instead of texting all day


def _tidy(v: str) -> str:
    return " ".join(v.split())


def _tidy_lines(v: str) -> str:
    """As written, line breaks too, but never more than one empty line in a row."""
    lines = [_tidy(line) for line in v.strip().splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines))


class RoomOut(BaseModel):
    id: uuid.UUID
    space_id: str  # the space's slug, or "open" for the porch
    title: str
    topic: str
    hosts: list[PersonOut]
    cap: int
    here: int
    faces: list[PersonOut]  # people who stepped forward to speak; listeners stay unseen
    starts_at: datetime | None  # only while it has not started
    opened_at: datetime | None = None  # once it has: when
    going: bool
    in_line: bool
    closing: bool
    closes_at: datetime | None = (
        None  # when a closing room is gone: the heads-up counts down to this
    )
    space_name: str  # the space's own name ("The porch" for the porch)
    ends_at: datetime | None  # None for the porch, which stays open
    host_approves_time: bool = False  # added time waits for a host to say yes
    knock: bool = True  # while a host is in, they let people in; false: straight in
    private: bool = False  # you need its code
    weekly: bool = False  # again every week, at the same time
    let_in: bool = True  # you host it, or gave the code
    code: str | None = None  # for its hosts only


class RoomVoiceOut(VoiceRef):
    """A voice note in a room. `url` is where to play it; null for one that stayed on the phone that made it."""

    url: str | None = None


class ReactionOut(BaseModel):
    emoji: str
    mine: bool
    by: list[
        str
    ]  # first names, in the order they reacted: shown when you tap it, never as a number


class ReactIn(BaseModel):
    emoji: str = Field(min_length=1, max_length=40)
    on: bool


class MessageOut(BaseModel):
    id: uuid.UUID
    author: PersonOut
    text: str
    voice: RoomVoiceOut | None
    pinned: bool
    suggested: bool
    at: datetime
    reactions: list[ReactionOut] = []


class NoteOut(BaseModel):
    id: uuid.UUID
    author: PersonOut
    text: str


class TimeAskOut(BaseModel):
    """Someone asked for more time in a room where the host approves it."""

    minutes: int
    by: PersonOut | None


class RoomViewOut(BaseModel):
    room: RoomOut
    joined: bool
    speaking: bool
    is_host: bool
    messages: list[MessageOut]  # only from when you came in
    pins: list[MessageOut]
    notes: list[NoteOut]
    pin_requests: list[MessageOut]  # hosts only
    # you aren't in: "waiting" to be let in, "not_now" from the host, or null
    door: Literal["waiting", "not_now"] | None = None
    keeper: str | None = None  # who'd let you in; null: nobody has to, you can come in
    knocks: list[PersonOut] = []  # hosts only: who's at the door
    listeners: list[PersonOut] = []  # hosts only: in the room, and not speaking
    time_ask: TimeAskOut | None = None  # waiting for a host to say yes; everyone inside sees it


class OutsideOut(BaseModel):
    """A room, for someone who isn't in its space yet: enough to know what they're joining it for."""

    title: str  # empty in a private space
    space_id: str
    starts_at: datetime | None


class InviteIn(BaseModel):
    to: list[uuid.UUID] = Field(min_length=1, max_length=100)


class CurrentOut(BaseModel):
    id: uuid.UUID | None


class MoveIn(BaseModel):
    starts_at: AwareDatetime


class RoomAboutIn(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    topic: str = Field(default="", max_length=TOPIC_MAX)  # what it's about

    @field_validator("title")
    @classmethod
    def _t(cls, v: str) -> str:
        return _tidy(v)

    @field_validator("topic")
    @classmethod
    def _about(cls, v: str) -> str:
        return _tidy_lines(v)

    @model_validator(mode="after")
    def _title(self) -> "RoomAboutIn":
        if not self.title:
            raise ValueError("A room needs a name.")
        return self


class OpenRoomIn(RoomAboutIn):
    space_id: str = Field(min_length=2, max_length=40)
    cap: int = Field(ge=CAP_MIN, le=CAP_MAX)
    starts_at: AwareDatetime | None = None
    minutes: Literal[15, 30, 60, 120] = 60  # how long it runs from when it starts
    host_approves_time: bool = False  # added time waits for a host to say yes
    private: bool = False  # people come in with a code
    knock: bool = True  # then a host lets them in; false: straight in
    weekly: bool = False  # a planned one: again every week, at the same time


class MessageIn(BaseModel):
    text: str = Field(default="", max_length=1000)
    voice: VoiceRef | None = None

    @field_validator("text")
    @classmethod
    def _t(cls, v: str) -> str:
        return v.strip()

    @model_validator(mode="after")
    def _some(self) -> "MessageIn":
        if not self.text and self.voice is None:
            raise ValueError("Say something, or send a voice note.")
        return self


class NoteIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)

    @field_validator("text")
    @classmethod
    def _t(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("A note needs some words.")
        return v


class CapIn(BaseModel):
    cap: int = Field(ge=CAP_MIN, le=CAP_MAX)


class MoreTimeIn(BaseModel):
    minutes: Literal[15, 30, 60] = 30


class EndsOut(BaseModel):
    ends_at: datetime
    asked: bool = False  # the host approves added time: this was an ask, and ends_at has not moved


class CodeIn(BaseModel):
    code: str = Field(max_length=20)

    @field_validator("code")
    @classmethod
    def _digits(cls, v: str) -> str:
        return "".join(c for c in v if c in "0123456789")


class CodeOut(BaseModel):
    code: str


class KnockIn(BaseModel):
    on: bool


class CapOut(BaseModel):
    cap: int


class ToggleOut(BaseModel):
    on: bool


class JoinedOut(BaseModel):
    waiting: bool  # a host is there: you knocked, and come in once they let you


class DoorIn(BaseModel):
    who: uuid.UUID | None = None  # null: everyone waiting
    yes: bool


class CreatedOut(BaseModel):
    id: uuid.UUID
