"""Live rooms. Nothing here is meant to last: a closed or emptied room is deleted with its chat and notes.

The porch is the one room that belongs to no space and never closes; its chat is cleared as it ages.
"""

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
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ids import uuid7


class Room(Base):
    __tablename__ = "rooms"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    # null only for the porch, which is open to everyone
    space_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("spaces.id", ondelete="CASCADE"))
    porch: Mapped[bool] = mapped_column(Boolean, server_default="false")
    title: Mapped[str] = mapped_column(Text)
    topic: Mapped[str] = mapped_column(Text, server_default="")
    cap: Mapped[int] = mapped_column(Integer)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # planned rooms: who's coming has been told that it's soon (1), and that it's open (2)
    reminded: Mapped[int] = mapped_column(SmallInteger, server_default="0", default=0)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # set when a host closes it: everyone inside gets a heads-up, then the sweep deletes it
    closing_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # when it ends (chosen on opening, up to 2 hours; people inside can add time near the end). None: the porch
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # set when the last person leaves; an empty room is deleted after a short while
    emptied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # chosen on opening: added time waits for a host to say yes (hosts add time straight away)
    host_approves_time: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # while a host is in it, people knock and are let in (door.py). False: they come straight in
    knock: Mapped[bool] = mapped_column(Boolean, server_default="true", default=True)
    # every week at the same time on this clock (the host's time zone), for this many minutes; None: just once.
    # weekly.py plans the next one, with the same id, so its link and its code work week after week
    weekly_tz: Mapped[str | None] = mapped_column(Text)
    weekly_minutes: Mapped[int | None] = mapped_column(Integer)
    # how many weeks running nobody has come; -1 once someone has, this week
    weekly_missed: Mapped[int] = mapped_column(SmallInteger, server_default="0", default=0)
    # a private room's code, like a meeting code: whoever has it comes in. None: a room anyone who can see it joins
    code: Mapped[str | None] = mapped_column(Text)
    # one ask at a time, waiting for a host: how many minutes, and who asked
    time_asked_minutes: Mapped[int | None] = mapped_column(Integer)
    time_asked_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL", name="rooms_time_asked_by_fkey")
    )

    __table_args__ = (
        CheckConstraint("cap between 2 and 50", name="cap_range"),
        CheckConstraint("char_length(title) between 1 and 60", name="title_length"),
        CheckConstraint("char_length(topic) <= 500", name="topic_length"),
        CheckConstraint("porch or space_id is not null", name="space_unless_porch"),
        Index("ix_rooms_space", "space_id"),
        Index("uq_rooms_code", "code", unique=True),
        Index("uq_rooms_one_porch", "porch", unique=True, postgresql_where="porch"),
    )


class RoomHost(Base):
    __tablename__ = "room_hosts"

    room_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )


class RoomPass(Base):
    """Someone with a way into a room. In a private one it also lets them see it, from outside its space too."""

    __tablename__ = "room_passes"

    room_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # a host let them in or invited them, or was away when they came: no knocking. False: they only gave the code
    ok: Mapped[bool] = mapped_column(Boolean, server_default="false")

    __table_args__ = (Index("ix_room_passes_user", "user_id"),)


class RoomKnock(Base):
    """At the door, waiting for a host to let them in (door.py)."""

    __tablename__ = "room_knocks"

    room_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # when a host said not now
    no_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class RoomRemoved(Base):
    """Someone a host removed: this room is closed to them for good."""

    __tablename__ = "room_removed"

    room_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RoomMember(Base):
    """Who is in a room right now. One room per person: joining another moves you."""

    __tablename__ = "room_members"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    room_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"))
    # listeners are invisible; speakers show as faces and can write
    speaking: Mapped[bool] = mapped_column(Boolean, server_default="false")
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # the last time their app checked in. Someone who closes the tab without pressing Leave stops
    # checking in, and the worker takes them out, so their room can empty and end.
    seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("ix_room_members_room", "room_id"),)


class RoomMessage(Base):
    __tablename__ = "room_messages"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    room_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"))
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    text: Mapped[str] = mapped_column(Text, server_default="")
    voice: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    pinned: Mapped[bool] = mapped_column(Boolean, server_default="false")
    # someone asked a host to pin it
    suggested: Mapped[bool] = mapped_column(Boolean, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("char_length(text) <= 1000", name="text_length"),
        Index("ix_room_messages_room_created", "room_id", "created_at"),
    )


class RoomReaction(Base):
    """An emoji someone put on a message. Gone with the message, or its room."""

    __tablename__ = "room_reactions"

    message_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("room_messages.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    # a usual emoji, or one somebody made, written as in a message (:name~code:)
    emoji: Mapped[str] = mapped_column(Text, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (CheckConstraint("char_length(emoji) between 1 and 40", name="emoji_length"),)


class RoomNote(Base):
    """A note someone shared with the room. Gone with the room, unless people saved it to their own notebook."""

    __tablename__ = "room_notes"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    room_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"))
    author_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("char_length(text) between 1 and 500", name="text_length"),
        Index("ix_room_notes_room", "room_id"),
    )


class RoomLine(Base):
    """Waiting for a place in a full room."""

    __tablename__ = "room_line"

    room_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RoomGoing(Base):
    """Planning to come to a room that has not started yet."""

    __tablename__ = "room_going"

    room_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
