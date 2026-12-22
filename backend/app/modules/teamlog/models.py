import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class TeamAction(Base):
    """One thing someone on the team did. Only ever added: nothing in the app changes or deletes one."""

    __tablename__ = "team_actions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    # who did it: the name as it was, so it still says who after they leave Niamind
    by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    by_name: Mapped[str] = mapped_column(Text)
    did: Mapped[str] = mapped_column(Text)  # "suspended {person}"
    # who it was about: the account, never a copy of the name, so nothing of theirs outlives it
    person_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    place: Mapped[str] = mapped_column(Text, server_default="")
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("ix_team_actions_at", "at"),)
