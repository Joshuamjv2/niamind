import re
import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator

from app.modules.accounts.people import PersonOut
from app.modules.media.schemas import MediaOut

ABOUT_MIN = 40  # enough to tell someone what they would be joining
ABOUT_MAX = 280
RULES_MAX = 8
PHOTOS_MAX = 12  # the most the team can allow; the number in use is the space_photos limit


def _one_line(v: str) -> str:
    return re.sub(r"\s+", " ", v).strip()


class Rule(BaseModel):
    """One house rule: a short title, and a line on what it means here if that helps."""

    title: str = Field(min_length=3, max_length=60)
    detail: str = Field(default="", max_length=160)

    @field_validator("title", "detail")
    @classmethod
    def _tidy(cls, v: str) -> str:
        return _one_line(v)


def _about(v: str) -> str:
    v = _one_line(v)
    if len(v) < ABOUT_MIN:
        raise ValueError(
            f"Tell people a bit more: at least {ABOUT_MIN} characters, so they know what they're joining."
        )
    return v


def _mark(v: str | None) -> str | None:
    """A single letter or digit, or one emoji (a few code points at most, no spaces)."""
    if v is None:
        return None
    v = v.strip()
    if not v or len(v) > 8 or any(c.isspace() for c in v):
        raise ValueError("Use one letter, or one emoji.")
    if any(c.isalnum() for c in v):
        if len(v) != 1:
            raise ValueError("Use one letter, or one emoji.")
        return v.upper()
    return v


class SpaceFields(BaseModel):
    """What a space's starter writes about it. Shared by creating and editing."""

    about: str = Field(default="", max_length=ABOUT_MAX)
    colour: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
    # in lists: Niamind's own small drawing, one letter or emoji, or a photo (over either)
    ours: bool = False
    mark: str | None = Field(default=None, max_length=8)
    picture: uuid.UUID | None = None
    cover: uuid.UUID | None = None  # across the top of it
    topics: list[str] = Field(default=[], max_length=3)  # what it's about, from the team's list
    # its starter's own words for what it's about, when the list has nothing that fits (the team sorts them)
    own_topics: list[Annotated[str, Field(min_length=2, max_length=40)]] = Field(
        default=[], max_length=3
    )
    private: bool = False  # people ask to join, and a keeper lets them in
    rules: list[Rule] = Field(default_factory=list, max_length=RULES_MAX)
    photos: list[uuid.UUID] = Field(default_factory=list, max_length=PHOTOS_MAX)

    @field_validator("about")
    @classmethod
    def _about_ok(cls, v: str) -> str:
        return _about(v)

    @field_validator("mark")
    @classmethod
    def _mark_ok(cls, v: str | None) -> str | None:
        return _mark(v)


class CreateSpaceIn(SpaceFields):
    title: str = Field(min_length=1, max_length=40)

    @field_validator("title")
    @classmethod
    def _tidy(cls, v: str) -> str:
        return _one_line(v)


class UpdateSpaceIn(BaseModel):
    """Only the fields you send change. Send cover or picture: null to remove that photo."""

    title: str | None = Field(default=None, min_length=3, max_length=40)
    about: str | None = Field(default=None, max_length=ABOUT_MAX)
    colour: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    # in lists: Niamind's own small drawing, one letter or emoji, or a photo (over either)
    ours: bool = False
    mark: str | None = Field(default=None, max_length=8)
    picture: uuid.UUID | None = None
    cover: uuid.UUID | None = None  # across the top of it
    rules: list[Rule] | None = Field(default=None, max_length=RULES_MAX)
    private: bool | None = None
    topics: list[str] | None = Field(default=None, max_length=3)  # the whole set
    own_topics: list[Annotated[str, Field(min_length=2, max_length=40)]] | None = Field(
        default=None, max_length=3
    )
    # the whole set, in order: photos left out are removed
    photos: list[uuid.UUID] | None = Field(default=None, max_length=PHOTOS_MAX)

    @field_validator("title")
    @classmethod
    def _title(cls, v: str | None) -> str | None:
        return None if v is None else _one_line(v)

    @field_validator("about")
    @classmethod
    def _about_ok(cls, v: str | None) -> str | None:
        return None if v is None else _about(v)

    @field_validator("mark")
    @classmethod
    def _mark_ok(cls, v: str | None) -> str | None:
        return _mark(v)


class JoinIn(BaseModel):
    """A space with house rules asks you to agree to them as you join."""

    agree_rules: bool = False
    via: Literal["page"] | None = None  # came through the space's public page
    shown: bool = False  # friends may see you're in it


class ShownIn(BaseModel):
    on: bool


class JoinOut(BaseModel):
    status: Literal["open"] = "open"


class CreatedOut(BaseModel):
    id: str
    status: Literal["open", "waiting"]


class Keeper(BaseModel):
    name: str
    handle: str


class KnownOut(BaseModel):
    """A friend who is in a space and lets their friends see it."""

    person: PersonOut


class SaidNo(BaseModel):
    """Why a space wasn't approved: one of approving.REASONS, and the team's own words, if any."""

    reason: str
    words: str = ""


class SayNoIn(BaseModel):
    reason: Literal["same", "name", "about", "not_for_us"]
    words: str = Field(default="", max_length=400)

    @field_validator("words")
    @classmethod
    def _tidy(cls, v: str) -> str:
        return v.strip()


class ApprovingIO(BaseModel):
    on: bool


class AskingOut(BaseModel):
    """Someone a keeper removed, asking to come back: for this space's keepers only."""

    person: PersonOut
    words: str  # theirs
    reason: str  # the keeper's, from when they were removed
    removed_at: datetime


class AskIn(BaseModel):
    """Asking to join a private space, with a few words if you like."""

    words: str = Field(default="", max_length=200)
    agree_rules: bool = False
    shown: bool = False
    via: Literal["page"] | None = None

    @field_validator("words")
    @classmethod
    def _tidy(cls, v: str) -> str:
        return v.strip()


class AnswerAsksIn(BaseModel):
    people: list[uuid.UUID] = Field(min_length=1, max_length=200)
    yes: bool


class WantsInOut(BaseModel):
    """Someone asking to join, as its keepers see it."""

    person: PersonOut
    words: str
    at: datetime


class SpaceOut(BaseModel):
    """A space as the app shows it. `id` is the slug. No member counts."""

    id: str
    title: str
    initial: str  # its letter or emoji; "": our own small drawing
    colour: str
    about: str
    status: Literal["open", "waiting", "declined"]
    no: SaidNo | None = None  # for its starter and the team
    joined: bool
    mine: bool = False
    live: bool = False
    fresh: bool = False
    rules: list[Rule] = []
    cover: MediaOut | None = None
    picture: MediaOut | None = None  # the photo that stands for it in lists
    photos: list[MediaOut] = []
    keepers: list[Keeper] = []  # the people in charge, shown so everyone knows who looks after it
    can_edit: bool = False  # its starter, a keeper, or the Niamind team
    # only on one space, for someone its keepers took out of it: "removed", then "asked" once they asked the
    # keepers to let them back. After a no the space is gone for them, so there's no third state.
    removed: Literal["removed", "asked"] | None = None
    private: bool = False
    gathering: bool = False  # posts and rooms open once enough people are in it
    opens_with: int = 0  # only while gathering: how many people it opens with
    needs: int = 0  # and how many of those are still to come
    # you asked to join this private one: "waiting", or "not_now" (you can ask again in a while)
    asked: Literal["waiting", "not_now"] | None = None
    invited: bool = False  # a keeper of this private one invited you: you can just join
    wants_in: list[WantsInOut] = []  # only on one space, for its starter and keepers
    asking: list[AskingOut] = []  # only on one space, for its starter and keepers
    shown: bool = False  # you're in it, and let your friends see that
    # friends of yours in it who let friends see; never a count, just whether there are others
    known: list[KnownOut] = []
    known_more: bool = False
    can_delete: bool = False
    topics: list[str] = []  # what it's about (topic slugs); public
    new_title: str | None = None  # a new name waiting for the team: only for those who can edit
    own_topics: list[
        str
    ] = []  # its starter's own words, waiting for the team: only for those who can edit


class NameIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)  # the waiting name being answered


class SeenIn(BaseModel):
    spaces: list[str] = Field(min_length=1, max_length=50)  # slugs


class InviteIn(BaseModel):
    to: list[uuid.UUID] = Field(min_length=1, max_length=50)


class KeeperIn(BaseModel):
    handle: str = Field(min_length=1, max_length=40)


class AdminSpaceOut(SpaceOut):
    """What the team sees: every space, with how many people are in it."""

    member_count: int = 0
    post_count: int = 0
    from_page: int = 0  # people who joined through its public page
    started_by: PersonOut | None = None
    asked_at: datetime | None = None
    renamed_by: PersonOut | None = None  # who asked for `new_title`, and when
    renamed_at: datetime | None = None
