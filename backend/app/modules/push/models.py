"""Phone notifications: which devices asked for them, and what's waiting to be sent."""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class PushDevice(Base):
    """One browser on one device that said yes. Its own choices sit with it: they're about that screen."""

    __tablename__ = "push_devices"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    # the address its browser's maker gave it, and the keys that lock what we send so only it can read it
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(Text)
    auth: Mapped[str] = mapped_column(Text)
    quiet: Mapped[bool] = mapped_column(Boolean, server_default="true")  # nothing 22:00 to 07:00
    hide_names: Mapped[bool] = mapped_column(Boolean, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("ix_push_devices_user", "user_id"),)


class PushWaiting(Base):
    """Something to send at `due_at`. Without a device: to all of theirs. With one: held for its quiet hours,
    or being tried again."""

    __tablename__ = "push_waiting"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    device_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("push_devices.id", ondelete="CASCADE")
    )
    kind: Mapped[str] = mapped_column(
        Text
    )  # letter, friend_request, room_soon, room_open, room_moved, room_off, room_invite
    about: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True)
    )  # the letter, the request or the room
    who: Mapped[str] = mapped_column(Text, server_default="")
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    tries: Mapped[int] = mapped_column(Integer, server_default="0", default=0)

    __table_args__ = (Index("ix_push_waiting_due", "due_at"),)
