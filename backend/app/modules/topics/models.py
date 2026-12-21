import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class Topic(Base):
    """Something people and spaces can be about ("Reading & books", "Late nights & sleep"). One list, kept by
    the Niamind team, so a person's interests and a space's topics always match."""

    __tablename__ = "topics"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    slug: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    position: Mapped[int] = mapped_column(Integer, server_default="0")
    hidden: Mapped[bool] = mapped_column(Boolean, server_default="false")  # no longer offered
    # which group it's offered in: things people enjoy, or what's going on in their life
    kind: Mapped[str] = mapped_column(Text, server_default="enjoy")

    __table_args__ = (Index("uq_topics_slug", "slug", unique=True),)


class SpaceTopic(Base):
    """What a space is about (one to three). Public: it describes the space."""

    __tablename__ = "space_topics"

    space_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("spaces.id", ondelete="CASCADE"), primary_key=True
    )
    topic_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE"), primary_key=True
    )

    __table_args__ = (Index("ix_space_topics_topic", "topic_id"),)


class UserInterest(Base):
    """What someone said they're interested in. Private: only used to order what they see, never shown."""

    __tablename__ = "user_interests"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    topic_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE"), primary_key=True
    )


class TopicSuggestion(Base):
    """Words someone wrote themselves: an interest of theirs, or (with a space) what their space is about. The
    team merges them into a topic or adds them as a new one; until then they only wait on the team's list."""

    __tablename__ = "topic_suggestions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    space_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("spaces.id", ondelete="CASCADE"))
    words: Mapped[str] = mapped_column(Text)
    norm: Mapped[str] = mapped_column(Text)  # lower case, letters and digits only, for grouping
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("char_length(words) between 2 and 40", name="words_length"),
        Index("ix_topic_suggestions_norm", "norm"),
        Index("ix_topic_suggestions_user", "user_id"),
    )
