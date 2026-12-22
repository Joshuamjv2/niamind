import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, StringConstraints

EntryId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._-]{1,64}$")]
Kind = Literal["journal", "drafts", "quick", "todos", "affirmations", "voices", "kv"]
Word = Annotated[str, Field(min_length=4, max_length=100)]


class SpareLock(BaseModel):
    salt: str
    rounds: int
    wrapped: str


class OldCopyOut(BaseModel):
    """A copy from when journals were locked with a code: what a device needs to open it, given the code."""

    id: uuid.UUID
    salt: str
    rounds: int
    wrapped: str
    sealed_code: str
    spare: SpareLock | None
    items: int
    updated_at: datetime


class JournalOut(BaseModel):
    lock: bool  # they put a lock on it
    open: bool  # and this device may see inside right now
    old_copy: OldCopyOut | None


class EntryIn(BaseModel):
    id: EntryId
    kind: Kind
    row: dict[str, Any] | None = None  # none: it was removed


class EntriesIn(BaseModel):
    entries: list[EntryIn] = Field(min_length=1, max_length=200)
    # bringing old pages in: anything the account already has (or removed) stays as it is
    keep: bool = False


class SavedOut(BaseModel):
    before: int  # the count just before these were saved, and after
    seq: int


class EntryOut(BaseModel):
    id: str
    kind: str
    seq: int
    row: dict[str, Any] | None


class EntriesOut(BaseModel):
    entries: list[EntryOut]
    more: bool


class LockIn(BaseModel):
    word: Word


class OpenIn(BaseModel):
    word: str = Field(min_length=1, max_length=100)


class KeyOut(BaseModel):
    key: str  # sent back as X-Journal-Key; stops working after a while away


class ForgotIn(BaseModel):
    """Either proves it's them."""

    password: str | None = Field(default=None, max_length=200)
    code: str | None = Field(default=None, pattern=r"^\d{6}$")


class OldItemOut(BaseModel):
    id: str
    seq: int
    gone: bool
    data: str | None  # base64; none when gone, or when it's big: fetch it on its own
    big: bool


class OldItemsOut(BaseModel):
    items: list[OldItemOut]
    more: bool
