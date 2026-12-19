import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class Post(Base):
    """Something shared in one space. Words, a list, or a recording (photos arrive with the media module)."""

    __tablename__ = "posts"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    space_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("spaces.id", ondelete="CASCADE"))
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    text: Mapped[str] = mapped_column(Text, server_default="")
    words: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    list: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    voice: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    mood: Mapped[str | None] = mapped_column(Text)
    private: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # what the author has already seen, so only new activity gets a dot
    seen_likes: Mapped[int] = mapped_column(Integer, server_default="0")
    seen_comments: Mapped[int] = mapped_column(Integer, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("kind in ('words', 'list', 'voice')", name="kind_known"),
        CheckConstraint("char_length(text) <= 2000", name="text_length"),
        Index("ix_posts_space_created", "space_id", "created_at"),
        Index("ix_posts_author_created", "author_id", "created_at"),
    )


class PostKeep(Base):
    """A post you kept to come back to. Only you see your kept posts; nobody is told."""

    __tablename__ = "post_keeps"

    post_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("ix_post_keeps_user", "user_id", "created_at"),)


class PostHeart(Base):
    """A private heart. Nobody ever sees a total; the author sees who."""

    __tablename__ = "post_hearts"

    post_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("ix_post_hearts_user", "user_id"),)


class CommentHeart(Base):
    """A private heart on a comment or reply. Like post hearts: the author alone sees how many."""

    __tablename__ = "comment_hearts"

    comment_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("comments.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("ix_comment_hearts_user", "user_id"),)


class Comment(Base):
    """A comment (parent is null) or a reply to one. Replies are one level deep."""

    __tablename__ = "comments"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    post_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"))
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    parent_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("comments.id", ondelete="CASCADE")
    )
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("char_length(text) between 1 and 1000", name="text_length"),
        Index("ix_comments_post_created", "post_id", "created_at"),
    )
