import uuid
from datetime import datetime
from typing import Annotated

from pydantic import Base64Bytes, BaseModel, Field, StringConstraints

ItemId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._-]{1,64}$")]
B64 = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9+/]+={0,2}$", max_length=1000)]


class LockIn(BaseModel):
    salt: B64
    rounds: int = Field(ge=300_000, le=10_000_000)
    wrapped: B64
    sealed_code: B64


class SpareLock(BaseModel):
    salt: B64
    rounds: int = Field(ge=300_000, le=10_000_000)
    wrapped: B64


class SpareIn(SpareLock):
    # only to check it's really their password: a spare key made from a typo would never open anything
    password: str = Field(min_length=1, max_length=200)


class CopyOut(BaseModel):
    id: uuid.UUID
    salt: str
    rounds: int
    wrapped: str
    sealed_code: str
    spare: SpareLock | None
    seq: int
    items: int  # so a device can check that everything arrived
    updated_at: datetime


class JournalOut(BaseModel):
    copy_: CopyOut | None = Field(serialization_alias="copy")


class ItemIn(BaseModel):
    id: ItemId
    data: Base64Bytes | None = None  # none: it was removed


class ItemsIn(BaseModel):
    items: list[ItemIn] = Field(min_length=1, max_length=100)


class SavedOut(BaseModel):
    before: int  # the count just before these were saved, and after
    seq: int
    seqs: dict[str, int]


class ItemOut(BaseModel):
    id: str
    seq: int
    gone: bool
    data: str | None  # base64; none when gone, or when it's big: fetch it on its own
    big: bool


class ItemsOut(BaseModel):
    items: list[ItemOut]
    more: bool
