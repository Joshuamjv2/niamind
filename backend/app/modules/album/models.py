import uuid
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class AlbumPhoto(Base):
    """One photo in someone's album. Their friends see it, unless it is kept just for them."""

    __tablename__ = "album_photos"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # the picture itself; deleting it (media.purge) takes this row with it
    media_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("media.id", ondelete="CASCADE"), unique=True
    )
    words: Mapped[str] = mapped_column(Text, server_default="")
    private: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # the day it belongs to: when it was taken or kept, as its owner says
    taken_on: Mapped[date] = mapped_column(Date, server_default=func.current_date())
    # how many hearts its owner has already seen, so only new ones get a dot
    seen_hearts: Mapped[int] = mapped_column(Integer, server_default="0")
    pinned_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )  # first in the album
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("char_length(words) <= 300", name="words_length"),
        Index("ix_album_photos_owner_taken", "owner_id", "taken_on"),
    )


class AlbumHeart(Base):
    """A private heart from a friend. Nobody sees a total; the owner sees who."""

    __tablename__ = "album_hearts"

    photo_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("album_photos.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("ix_album_hearts_user", "user_id"),)


class AlbumCollection(Base):
    """A named set of album photos, like "Sunday walks"."""

    __tablename__ = "album_collections"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(Text)
    # shared with friends: every photo in it is shared, including ones added later
    shared: Mapped[bool] = mapped_column(Boolean, server_default="false")
    pinned_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )  # first on the shelf
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("char_length(name) between 1 and 40", name="name_length"),
        Index("ix_album_collections_owner", "owner_id"),
    )


class AlbumCollectionPhoto(Base):
    __tablename__ = "album_collection_photos"

    collection_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("album_collections.id", ondelete="CASCADE"), primary_key=True
    )
    photo_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("album_photos.id", ondelete="CASCADE"), primary_key=True
    )

    __table_args__ = (Index("ix_album_collection_photos_photo", "photo_id"),)
