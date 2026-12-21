import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.ids import uuid7


class UserStatus(StrEnum):
    ACTIVE = "active"
    SUSPENDED = "suspended"
    BANNED = "banned"
    PENDING_DELETION = "pending_deletion"


class ChallengePurpose(StrEnum):
    VERIFY_EMAIL = "verify_email"
    RESET_PASSWORD = "reset_password"


class OAuthProvider(StrEnum):
    GOOGLE = "google"
    APPLE = "apple"


class ConsentKind(StrEnum):
    ADULT_18 = "adult_18"
    TERMS = "terms"


def _in(column: str, enum: type[StrEnum]) -> str:
    return f"{column} in ({', '.join(repr(m.value) for m in enum)})"


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    email: Mapped[str] = mapped_column(Text)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # null for people who only sign in with Google/Apple; they can add a password via "forgot password"
    password_hash: Mapped[str | None] = mapped_column(Text)
    handle: Mapped[str] = mapped_column(Text)
    display_name: Mapped[str] = mapped_column(Text)
    timezone: Mapped[str] = mapped_column(Text, server_default="Africa/Kampala")
    status: Mapped[str] = mapped_column(Text, server_default=UserStatus.ACTIVE.value)
    is_staff: Mapped[bool] = mapped_column(server_default=text("false"))
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    token_version: Mapped[int] = mapped_column(
        Integer, server_default="0"
    )  # bump to kill all access tokens
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deletion_requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    profile: Mapped["Profile"] = relationship(back_populates="user", uselist=False, lazy="selectin")

    __table_args__ = (
        CheckConstraint("handle ~ '^[a-z0-9_]{3,20}$'", name="handle_format"),
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        CheckConstraint(_in("status", UserStatus), name="status"),
        Index("uq_users_email", "email", unique=True),
        Index("uq_users_handle", "handle", unique=True),
        # search forgives spelling (pg_trgm)
        Index(
            "users_display_name_trgm",
            "display_name",
            postgresql_using="gin",
            postgresql_ops={"display_name": "gin_trgm_ops"},
        ),
        Index(
            "users_handle_trgm",
            "handle",
            postgresql_using="gin",
            postgresql_ops={"handle": "gin_trgm_ops"},
        ),
    )


class Profile(Base):
    __tablename__ = "profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    bio: Mapped[str] = mapped_column(Text, server_default="")
    about: Mapped[str] = mapped_column(Text, server_default="")
    link: Mapped[str] = mapped_column(
        Text, server_default=""
    )  # one web address, shown on your profile
    avatar_drawn: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    # others may share your posts outside Niamind (each post can still say no)
    posts_shareable: Mapped[bool] = mapped_column(Boolean, server_default="true")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    user: Mapped[User] = relationship(back_populates="profile")

    __table_args__ = (
        CheckConstraint("char_length(bio) <= 80", name="bio_len"),
        CheckConstraint("char_length(link) <= 200", name="link_len"),
        CheckConstraint("char_length(about) <= 300", name="about_len"),
    )


class Consent(Base):
    __tablename__ = "consents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(Text)
    version: Mapped[str] = mapped_column(Text)
    accepted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        CheckConstraint(_in("kind", ConsentKind), name="kind"),
        Index("ix_consents_user_id", "user_id"),
    )


class AuthChallenge(Base):
    """A 6-digit code sent by email. Stored hashed; locked after too many wrong tries."""

    __tablename__ = "auth_challenges"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    email: Mapped[str] = mapped_column(Text)
    purpose: Mapped[str] = mapped_column(Text)
    code_hash: Mapped[str] = mapped_column(Text)
    attempts: Mapped[int] = mapped_column(Integer, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(_in("purpose", ChallengePurpose), name="purpose"),
        # one live code per email and purpose
        Index(
            "uq_auth_challenges_live",
            "email",
            "purpose",
            unique=True,
            postgresql_where=text("consumed_at is null"),
        ),
    )


class RefreshToken(Base):
    """Opaque refresh tokens, stored hashed. A rotation family shares `family_id`."""

    __tablename__ = "refresh_tokens"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    family_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    token_hash: Mapped[str] = mapped_column(Text)
    user_agent: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    replaced_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))

    __table_args__ = (
        Index("uq_refresh_tokens_token_hash", "token_hash", unique=True),
        Index("ix_refresh_tokens_user_id", "user_id"),
        Index("ix_refresh_tokens_family_id", "family_id"),
    )


class OAuthIdentity(Base):
    """A Google/Apple account linked to a person. Matched on (provider, subject), never on email."""

    __tablename__ = "oauth_identities"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid7)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    provider: Mapped[str] = mapped_column(Text)
    subject: Mapped[str] = mapped_column(Text)
    email: Mapped[str | None] = mapped_column(
        Text
    )  # what the provider said at link time; informational
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(_in("provider", OAuthProvider), name="provider"),
        Index("uq_oauth_identities_provider_subject", "provider", "subject", unique=True),
        Index("uq_oauth_identities_user_provider", "user_id", "provider", unique=True),
    )
