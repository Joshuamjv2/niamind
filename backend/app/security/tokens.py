"""Access tokens (short JWTs), refresh tokens (opaque, hashed) and emailed codes (HMAC-hashed)."""

import hashlib
import hmac
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt

from app.config import get_settings
from app.ids import uuid7


class InvalidToken(Exception):
    pass


@dataclass(frozen=True)
class AccessClaims:
    user_id: uuid.UUID
    jti: str
    version: int
    two_step_at: datetime | None
    expires_at: datetime


def create_access_token(
    user_id: uuid.UUID,
    token_version: int = 0,
    *,
    now: datetime | None = None,
    two_step_at: datetime | None = None,
) -> tuple[str, int]:
    s = get_settings()
    issued = now or datetime.now(UTC)
    expires = issued + timedelta(minutes=s.access_token_minutes)
    payload = {
        "sub": str(user_id),
        "iat": int(issued.timestamp()),
        "exp": int(expires.timestamp()),
        "jti": uuid7().hex,
        "ver": token_version,
        "typ": "access",
    }
    if two_step_at:
        payload["ts2"] = int(two_step_at.timestamp())
    token = jwt.encode(payload, s.secret_key, algorithm=s.jwt_algorithm)
    return token, s.access_token_minutes * 60


def decode_access_token(token: str) -> AccessClaims:
    s = get_settings()
    try:
        data = jwt.decode(
            token,
            s.secret_key,
            algorithms=[s.jwt_algorithm],
            options={"require": ["sub", "exp", "iat", "jti"]},
        )
        if data.get("typ") != "access":
            raise InvalidToken("wrong token type")
        return AccessClaims(
            user_id=uuid.UUID(data["sub"]),
            jti=data["jti"],
            version=int(data.get("ver", 0)),
            two_step_at=datetime.fromtimestamp(data["ts2"], UTC) if data.get("ts2") else None,
            expires_at=datetime.fromtimestamp(data["exp"], UTC),
        )
    except (jwt.PyJWTError, ValueError, KeyError) as exc:
        raise InvalidToken(str(exc)) from exc


def new_refresh_token() -> tuple[str, str]:
    """Return (raw token for the cookie, sha256 hash for the database). 256 bits, so plain SHA-256 is enough."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_refresh_token(raw)


def hash_refresh_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def new_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_code(email: str, purpose: str, code: str) -> str:
    """Six digits are easy to brute force offline, so the hash is keyed with the server secret."""
    key = get_settings().secret_key.encode()
    return hmac.new(key, f"{purpose}:{email}:{code}".encode(), hashlib.sha256).hexdigest()


def codes_match(expected_hash: str, email: str, purpose: str, code: str) -> bool:
    return hmac.compare_digest(expected_hash, hash_code(email, purpose, code))
