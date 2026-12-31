import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy import text as text_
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
    comments_off: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # reported by several people: out of sight (except to its author) until the team looks at it
    held: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # taken down by the team or the space's keepers: gone for everyone, its author too. The team can put it
    # back for 30 days; after that the nightly tidy-up deletes it for good (photos and recording too)
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # its photos and recording are in the private place, so their addresses don't open (see posts/files.py)
    files_away: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # pinned to the top of its author's profile (two at most)
    pinned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # sharing outside Niamind: others may share it (if the author's setting allows), the author shared it
    # themselves, and whether the shared page shows the author's name (only they can choose that)
    share_open: Mapped[bool] = mapped_column(Boolean, server_default="true")
    author_shared: Mapped[bool] = mapped_column(Boolean, server_default="false")
    share_named: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # what the author has already seen, so only new activity gets a dot
    seen_likes: Mapped[int] = mapped_column(Integer, server_default="0")
    seen_comments: Mapped[int] = mapped_column(Integer, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("kind in ('words', 'list', 'voice')", name="kind_known"),
        CheckConstraint("char_length(text) <= 2000", name="text_length"),
        Index("ix_posts_space_created", "space_id", "created_at"),
        Index("ix_posts_author_created", "author_id", "created_at"),
        # the feed across all your spaces: walk back from the newest until there are enough
        Index(
            "ix_posts_feed",
            text_("created_at desc"),
            text_("id desc"),
            postgresql_where=text_("removed_at is null and not private"),
        ),
        # search forgives spelling (pg_trgm)
        Index(
            "posts_text_trgm",
            "text",
            postgresql_using="gin",
            postgresql_ops={"text": "gin_trgm_ops"},
        ),
        Index(
            "posts_list_trgm",
            text_("(list::text) gin_trgm_ops"),
            postgresql_using="gin",
            postgresql_where=text_("list is not null"),
        ),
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


class PostShare(Base):
    """Someone (not the author) shared a post outside Niamind. The author sees how many, never who."""

    __tablename__ = "post_shares"

    post_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("posts.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PostSend(Base):
    """Someone sent a post to a friend inside Niamind, once, with a ready line if they liked."""

    __tablename__ = "post_sends"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    post_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"))
    from_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    to_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    line: Mapped[str | None] = mapped_column(Text)
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint("post_id", "from_id", "to_id"),
        CheckConstraint("line in ('thought', 'helped', 'smile')", name="line_known"),
        Index("ix_post_sends_to", "to_id", "created_at"),
        Index("ix_post_sends_from", "from_id"),
    )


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
    held: Mapped[bool] = mapped_column(Boolean, server_default="false")  # see Post.held
    removed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )  # see Post.removed_at
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("char_length(text) between 1 and 1000", name="text_length"),
        Index("ix_comments_post_created", "post_id", "created_at"),
    )
