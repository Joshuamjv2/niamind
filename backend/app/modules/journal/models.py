"""The optional copy of someone's journal, kept in their account.

Everything here is locked on the person's own device before it is sent. The server holds locked bytes and a
key that is itself locked with the person's journal code, which is never sent. Nobody at Niamind can read a
journal, and nobody can reset the code.

If they like, their Niamind password can open it too: their device locks the same key a second time, with the
password. Nothing kept here opens either lock.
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
