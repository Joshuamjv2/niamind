import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class UploadRequest(BaseModel):
    kind: Literal["photo", "video"] = "photo"
    content_type: str = Field(max_length=100)
    size_bytes: int = Field(gt=0)


class UploadTarget(BaseModel):
    url: str
    method: Literal["PUT"] = "PUT"
    headers: dict[str, str]
    expires_in: int


class UploadOut(BaseModel):
    id: uuid.UUID
    upload: UploadTarget
    max_bytes: int


class CompleteIn(BaseModel):
    alt_text: str | None = Field(default=None, max_length=500)


class VariantOut(BaseModel):
    width: int
    height: int
    url: str  # WebP
    avif: str | None = None  # the same picture, smaller, as AVIF (photos from before it have none)


class MediaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    kind: str
    status: str
    alt_text: str | None
    width: int | None
    height: int | None
    placeholder: str | None
    variants: list[VariantOut]
    # a stable code when status is failed: not_an_image, unsupported_format, too_many_pixels, ...
    failure_code: str | None


class LimitsOut(BaseModel):
    kinds: list[str]
    content_types: list[str]
    max_bytes: int
    daily_uploads: int
    max_per_post: int
    space_photos: int
    album_photos: int
    sizes: list[int]
