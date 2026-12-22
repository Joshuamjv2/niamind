"""Things that broke, for the team to look at. The same problem again adds to its count instead of a new row.

Nothing here says who it happened to, or holds anything people wrote: see catch.py for what is kept."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class Problem(Base):
    __tablename__ = "problems"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    print: Mapped[str] = mapped_column(Text, unique=True)  # what makes two of them the same problem
    source: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)  # in plain words
    place: Mapped[str] = mapped_column(Text, server_default="")
    detail: Mapped[str] = mapped_column(Text, server_default="")  # for whoever fixes it
    times: Mapped[int] = mapped_column(Integer, server_default="1")
    since: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # how many of `times` the team has been emailed about; 0: not a word yet
    mailed_times: Mapped[int] = mapped_column(Integer, server_default="0")
    mailed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    fixed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    fixed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    __table_args__ = (
        CheckConstraint("source in ('server', 'app')", name="source"),
        Index("ix_problems_last_at", "last_at"),
    )
