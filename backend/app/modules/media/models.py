import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class MediaKind(StrEnum):
    PHOTO = "photo"
    VIDEO = "video"  # reserved: the column and API accept it, uploads answer video_not_supported


class MediaStatus(StrEnum):
    PENDING = "pending"  # upload address handed out, file not confirmed yet
    PROCESSING = "processing"
    READY = "ready"
    FAILED = "failed"


def _in(column: str, enum: type[StrEnum]) -> str:
    return f"{column} in ({', '.join(repr(m.value) for m in enum)})"


class Media(Base):
    __tablename__ = "media"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    owner_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE")
    )
    kind: Mapped[str] = mapped_column(Text, server_default=MediaKind.PHOTO.value)
    status: Mapped[str] = mapped_column(Text, server_default=MediaStatus.PENDING.value)
    declared_type: Mapped[str] = mapped_column(Text)
    declared_bytes: Mapped[int] = mapped_column(Integer)
    # where the raw upload waits (private bucket); removed once processed
    incoming_key: Mapped[str] = mapped_column(Text)
    # random, unguessable folder of the processed copies: photos/<token>/<width>.webp (in the public bucket)
    public_token: Mapped[str] = mapped_column(Text)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    placeholder: Mapped[str | None] = mapped_column(Text)  # average colour, e.g. #a3b18a
    variants: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default="[]")
    alt_text: Mapped[str | None] = mapped_column(Text)
    failure_code: Mapped[str | None] = mapped_column(Text)
    attempts: Mapped[int] = mapped_column(Integer, server_default="0")
    attached_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # the post it is in. Set null when that post goes (a whole space removed, say);
    # the worker then deletes the files of photos that are attached to nothing.
    post_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("posts.id", ondelete="SET NULL")
    )
    position: Mapped[int] = mapped_column(Integer, server_default="0")
    # or the space it belongs to: its cover, its picture in lists (one photo can be both), or (space_gallery) one of
    # its photos, in `position` order
    space_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("spaces.id", ondelete="SET NULL")
    )
    space_gallery: Mapped[bool] = mapped_column(server_default=text("false"))
    space_cover: Mapped[bool] = mapped_column(server_default=text("false"))
    space_picture: Mapped[bool] = mapped_column(server_default=text("false"))
    # or it is in its owner's album (album_photos points here)
    in_album: Mapped[bool] = mapped_column(server_default=text("false"))
    # or it is an emoji someone made (emojis points here)
    in_emoji: Mapped[bool] = mapped_column(server_default=text("false"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ready_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint(_in("kind", MediaKind), name="kind"),
        CheckConstraint(_in("status", MediaStatus), name="status"),
        CheckConstraint("alt_text is null or char_length(alt_text) <= 500", name="alt_length"),
        Index("ix_media_owner_created", "owner_id", text("created_at desc")),
        Index("ix_media_status_updated", "status", "updated_at"),
        Index("uq_media_public_token", "public_token", unique=True),
        Index("ix_media_post", "post_id"),
        Index("ix_media_space", "space_id"),
    )
