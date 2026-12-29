"""Updates: the few things worth telling someone about, shown under the bell.

Kept calm on purpose: no likes, no comment counts. Each update is one short thing that happened, with where
it should take you. Read or not is one moment per person (`users_seen`), not per update.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Index, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class Update(Base):
    __tablename__ = "updates"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # letter, friend_request, friend_yes, space_opened, space_asked, space_declined, removed, let_back, report_handled, post_back, post_sent, emoji_sent, space_invite
    # room_soon, room_open, room_moved, room_off, room_invite
    kind: Mapped[str] = mapped_column(Text)
    data: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("ix_updates_user_created", "user_id", "created_at"),)


class UpdatesSeen(Base):
    """When someone last opened their updates: anything newer gets the dot."""

    __tablename__ = "updates_seen"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
