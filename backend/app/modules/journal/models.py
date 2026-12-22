"""Someone's journal, kept in their account: pages, drafts, notes, to-dos, notes to self and recordings.

Only they ever see it. What it says is sealed before it's saved (see security/box.py), so it can't be read from the
database, a backup or the file storage, and no screen for the team shows any of it.

They can put a lock of their own on it. While it's locked, nothing in it is handed out, not even to them, until they
type it.
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class Journal(Base):
    """One per person, made the first time they write something or lock it."""

    __tablename__ = "journals"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # goes up by one with every entry saved: a device asks for everything after the last one it has
    seq: Mapped[int] = mapped_column(BigInteger, server_default="0", default=0)
    lock_hash: Mapped[str | None] = mapped_column(Text)
    # a new lock closes the journal everywhere it was open
    lock_no: Mapped[int] = mapped_column(Integer, server_default="0", default=0)


class JournalEntry(Base):
    __tablename__ = "journal_entries"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    seq: Mapped[int] = mapped_column(BigInteger)
    # sealed. None once it's removed: the person's other devices still need to hear that it's gone
    body: Mapped[bytes | None] = mapped_column(LargeBinary)
    # a recording's sound is a file of its own, sealed too
    file: Mapped[str | None] = mapped_column(Text)
    size: Mapped[int] = mapped_column(Integer, server_default="0")

    __table_args__ = (Index("ix_journal_entries_user_seq", "user_id", "seq"),)


# ---- until 23 Dec 2026 a journal stayed on the phone, with an optional copy here that only a code could open. Those
# copies wait until their owner opens them once more (which moves everything into `journal_entries`)


class JournalCopy(Base):
    __tablename__ = "journal_copies"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # changes when someone starts again, so a device holding the old one knows
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), default=uuid.uuid4, unique=True)
    # how the device turns the code into a key, and what that key opens. All base64, all useless without the code
    salt: Mapped[str] = mapped_column(Text)
    rounds: Mapped[int] = mapped_column(Integer)
    wrapped: Mapped[str] = mapped_column(Text)
    # the code, locked with the journal's own key: a device that has the journal open can show it
    sealed_code: Mapped[str] = mapped_column(Text)
    # the same key, locked with their password instead. Dropped whenever the password changes: it wouldn't fit
    spare_salt: Mapped[str | None] = mapped_column(Text)
    spare_rounds: Mapped[int | None] = mapped_column(Integer)
    spare_wrapped: Mapped[str | None] = mapped_column(Text)
    # goes up by one with every item saved; a device asks for everything after the last one it has
    seq: Mapped[int] = mapped_column(BigInteger, server_default="0", default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class JournalItem(Base):
    """One locked thing: a page, a note, a recording. Which of those it is, is inside the lock."""

    __tablename__ = "journal_items"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("journal_copies.user_id", ondelete="CASCADE"), primary_key=True
    )
    id: Mapped[str] = mapped_column(Text, primary_key=True)
    seq: Mapped[int] = mapped_column(BigInteger)
    # small things sit here; bigger ones (recordings) are a file, `key`
    data: Mapped[bytes | None] = mapped_column(LargeBinary)
    key: Mapped[str | None] = mapped_column(Text)
    size: Mapped[int] = mapped_column(Integer, server_default="0")
    # removed on one device: the others need to hear about it
    gone: Mapped[bool] = mapped_column(Boolean, server_default="false")

    __table_args__ = (Index("ix_journal_items_user_seq", "user_id", "seq"),)
