"""Emojis people make themselves, each person's own library, and their own names for the usual ones.

In a message a made emoji is written `:name~code:`. The code finds the picture; the name is what's left to read
where pictures can't show, or once the emoji is gone.
"""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class Emoji(Base):
    __tablename__ = "emojis"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    code: Mapped[str] = mapped_column(Text)
    maker_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    media_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("media.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("char_length(name) between 1 and 24", name="name_length"),
        Index("uq_emojis_code", "code", unique=True),
        Index("ix_emojis_maker", "maker_id"),
        Index("ix_emojis_media", "media_id"),
    )


class SavedEmoji(Base):
    """One emoji in someone's library, under the name they use for it."""

    __tablename__ = "saved_emojis"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    emoji_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("emojis.id", ondelete="CASCADE"), primary_key=True
    )
    name: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("char_length(name) between 1 and 24", name="name_length"),
        # two with one name couldn't be told apart when typed as :name:
        UniqueConstraint("user_id", "name", name="uq_saved_emojis_name"),
        Index("ix_saved_emojis_emoji", "emoji_id"),
    )


class EmojiSend(Base):
    """Someone sent an emoji to a friend, once (sending.py)."""

    __tablename__ = "emoji_sends"

    emoji_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("emojis.id", ondelete="CASCADE"), primary_key=True
    )
    from_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    to_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        Index("ix_emoji_sends_from", "from_id"),
        Index("ix_emoji_sends_to", "to_id"),
    )


class EmojiName(Base):
    """What someone calls one of the usual emojis. Only they see it."""

    __tablename__ = "emoji_names"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    emoji: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)

    __table_args__ = (
        CheckConstraint("char_length(name) between 1 and 24", name="name_length"),
        CheckConstraint("char_length(emoji) <= 16", name="emoji_length"),
    )
