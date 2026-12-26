"""Blocks and reports: the two ways people keep themselves safe from someone.

A block keeps two people apart both ways and is never told. A report goes to the Niamind team only: not to the
person reported, not to a space's keepers, and the team never sees who reported.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7

KINDS = ("post", "comment", "message", "letter", "person", "emoji")
REASONS = ("unkind", "sexual", "spam", "danger", "underage", "other")
# about a person rather than a post: these go to the team, not to a space's keepers
TEAM_ONLY = ("danger", "underage")
STATUSES = ("open", "removed", "kept", "suspended", "reached")


class Block(Base):
    __tablename__ = "blocks"

    blocker_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    blocked_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("blocker_id <> blocked_id", name="not_self"),
        Index("ix_blocks_blocked", "blocked_id"),
    )


class Report(Base):
    """One person's report of one thing. The reporter is kept only so the same person can't report the same
    thing twice and to hide it for them; the team's list never shows it."""

    __tablename__ = "reports"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    # empty once whoever sent it has deleted their account: what they reported still needs looking at
    reporter_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    kind: Mapped[str] = mapped_column(Text)
    target_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    # who wrote it (or the person reported): what "Suspend" and "Reach out" act on
    subject_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    # the space a reported post or comment is in: its keepers see the report (never who sent it)
    space_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("spaces.id", ondelete="SET NULL"))
    reason: Mapped[str] = mapped_column(Text)
    note: Mapped[str] = mapped_column(Text, server_default="")
    # a copy of what was reported and where, so the team can read it even after a room closes
    excerpt: Mapped[str] = mapped_column(Text, server_default="")
    place: Mapped[str] = mapped_column(Text, server_default="")
    # our own copy of a reported recording or picture (safety/copies.py), until 30 days after the team decided
    copies: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(Text, server_default="open")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    handled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        UniqueConstraint("reporter_id", "kind", "target_id", name="uq_reports_once"),
        CheckConstraint(f"kind in {KINDS}", name="kind_known"),
        CheckConstraint(f"reason in {REASONS}", name="reason_known"),
        CheckConstraint(f"status in {STATUSES}", name="status_known"),
        CheckConstraint("char_length(note) <= 500", name="note_length"),
        Index("ix_reports_status_created", "status", "created_at"),
        Index("ix_reports_target", "kind", "target_id"),
        Index("ix_reports_space", "space_id", "status"),
    )


class SpaceRemoval(Base):
    """Someone the people who look after a space took out of it. They can't join again unless its keepers
    let them back. They can ask the keepers once; the keeper's reason is never shown to them, nor who
    removed them. After a no the space is gone for them."""

    __tablename__ = "space_removals"

    space_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("spaces.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    note: Mapped[str] = mapped_column(Text, server_default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # their side, when they ask the keepers to let them back (once)
    appeal: Mapped[str | None] = mapped_column(Text)
    appealed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # set when the keepers said no: final
    upheld_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint("char_length(note) <= 300", name="note_length"),
        CheckConstraint("char_length(appeal) <= 500", name="appeal_length"),
        Index("ix_space_removals_appealed", "appealed_at"),
    )
