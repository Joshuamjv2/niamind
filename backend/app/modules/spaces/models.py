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
    SmallInteger,
    Text,
    false,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class Space(Base):
    """A small community. `waiting` until the team says yes, then `open` (or `declined`, for its starter to
    change and send again). Only an open one is seen by others. Public id is the slug."""

    __tablename__ = "spaces"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    slug: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    initial: Mapped[str] = mapped_column(Text)
    colour: Mapped[str] = mapped_column(Text)
    about: Mapped[str] = mapped_column(Text, server_default="")
    # house rules: [{"title": "Be kind", "detail": "..."}], shown before anyone joins
    rules: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default="[]")
    status: Mapped[str] = mapped_column(Text, server_default="open")
    # open to join, but posts and rooms wait for enough people (gathering.py)
    gathering: Mapped[bool] = mapped_column(server_default=false())
    # how many it waits for: the team's number on the day it was approved
    opens_with: Mapped[int | None] = mapped_column(SmallInteger)
    # private: people ask to join and a keeper lets them in. Its name and description can still be found
    private: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    asked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # what the team said when it wasn't a yes (approving.REASONS), and any words of theirs
    no_reason: Mapped[str | None] = mapped_column(Text)
    no_words: Mapped[str] = mapped_column(Text, server_default="")
    # a new name for an open space, waiting for the team's yes; the old one stays up until then
    new_title: Mapped[str | None] = mapped_column(Text)
    new_title_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    new_title_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sort_order: Mapped[int] = mapped_column(Integer, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("slug ~ '^[a-z0-9-]{2,40}$'", name="slug_format"),
        CheckConstraint("colour ~ '^#[0-9A-Fa-f]{6}$'", name="colour_format"),
        CheckConstraint("status in ('open', 'waiting', 'declined')", name="status_known"),
        CheckConstraint("char_length(about) <= 280", name="about_length"),
        Index("uq_spaces_slug", "slug", unique=True),
        Index("ix_spaces_created_by", "created_by"),
        # search forgives spelling (pg_trgm)
        Index(
            "spaces_title_trgm",
            "title",
            postgresql_using="gin",
            postgresql_ops={"title": "gin_trgm_ops"},
        ),
        Index(
            "spaces_about_trgm",
            "about",
            postgresql_using="gin",
            postgresql_ops={"about": "gin_trgm_ops"},
        ),
    )


class SpaceMember(Base):
    """You are in a space."""

    __tablename__ = "space_members"

    space_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("spaces.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # how they found it: "page" when they came through the space's public page
    joined_via: Mapped[str | None] = mapped_column(Text)
    # their friends may see they're here; off until they say so. Nobody else outside the space ever can
    shown: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    # when they last looked at its posts: only later ones give it a dot. Only for their own eyes
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (Index("ix_space_members_user", "user_id"),)


class SpaceAsk(Base):
    """Someone asking to join a private space. Gone once they're let in; after a "not now" it stays a while, so
    they can't ask again straight away."""

    __tablename__ = "space_asks"

    space_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("spaces.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    words: Mapped[str] = mapped_column(Text, server_default="")
    shown: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    joined_via: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    not_now_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint("char_length(words) <= 200", name="words_length"),
        Index("ix_space_asks_user", "user_id"),
    )


class SpaceKeeper(Base):
    """Someone put in charge of a space by the Niamind team: they can edit it like its starter."""

    __tablename__ = "space_keepers"

    space_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("spaces.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    added_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("ix_space_keepers_user", "user_id"),)
