"""Friends and letters. Letters travel only between friends, arrive at the next post, and cost a stamp."""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Text,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7

PAPERS = ("cream", "sky", "blush", "sage")
STYLES = ("hand", "lined", "plain")


class FriendRequest(Base):
    __tablename__ = "friend_requests"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    from_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    to_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # where you met: the name of a space you share
    via: Mapped[str] = mapped_column(Text, server_default="")
    # they joined from a letter you wrote them (links.py): they may write back before you say yes
    by_letter: Mapped[bool] = mapped_column(server_default=false())
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint("from_id", "to_id", name="uq_friend_requests_pair"),
        CheckConstraint("from_id <> to_id", name="not_self"),
        Index("ix_friend_requests_to", "to_id"),
    )


class Friendship(Base):
    """One row per pair, the smaller id first."""

    __tablename__ = "friendships"

    user_a: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    user_b: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("user_a < user_b", name="ordered"),
        Index("ix_friendships_b", "user_b"),
    )


class Letter(Base):
    __tablename__ = "letters"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    from_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    to_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    body: Mapped[str] = mapped_column(Text)
    paper: Mapped[str] = mapped_column(Text)
    style: Mapped[str] = mapped_column(Text)
    signature: Mapped[str] = mapped_column(Text, server_default="")  # an SVG path drawn by hand
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # the next post after sealing; the letter is invisible to the reader until then
    deliver_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    returned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # waits for the reader to say yes to being friends; until then deliver_at is far away (service.HELD)
    held: Mapped[bool] = mapped_column(server_default=false())

    __table_args__ = (
        CheckConstraint("char_length(body) between 1 and 1500", name="body_length"),
        CheckConstraint("char_length(signature) <= 20000", name="signature_length"),
        CheckConstraint(f"paper in {PAPERS}", name="paper_known"),
        CheckConstraint(f"style in {STYLES}", name="style_known"),
        Index("ix_letters_to_deliver", "to_id", "deliver_at"),
        Index("ix_letters_from_created", "from_id", "created_at"),
    )


class LetterLink(Base):
    """A letter for someone who isn't here yet, opened from niamind.com/letters/<code> (links.py)."""

    __tablename__ = "letter_links"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    code: Mapped[str] = mapped_column(Text, unique=True)
    from_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(Text)  # who it's for, as the writer calls them
    body: Mapped[str] = mapped_column(Text)
    paper: Mapped[str] = mapped_column(Text)
    style: Mapped[str] = mapped_column(Text)
    signature: Mapped[str] = mapped_column(Text, server_default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    emailed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # the space it also invites them to
    space_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("spaces.id", ondelete="SET NULL"))
    # the one person who joined from it
    taken_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    taken_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint("char_length(body) <= 1500", name="body_length"),
        CheckConstraint("char_length(signature) <= 20000", name="signature_length"),
        CheckConstraint(f"paper in {PAPERS}", name="paper_known"),
        CheckConstraint(f"style in {STYLES}", name="style_known"),
        Index("ix_letter_links_from_created", "from_id", "created_at"),
    )


class NoLetters(Base):
    """Someone who asked us not to email them letters. Only a scrambled mark: it can't be turned back into an address."""

    __tablename__ = "no_letters"

    mark: Mapped[str] = mapped_column(Text, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
