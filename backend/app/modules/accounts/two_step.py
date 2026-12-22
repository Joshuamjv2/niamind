"""Two-step sign-in for the Niamind team: after the password (or Google/Apple), 6 digits from an app on a phone.

- The Team page and everything the team can do stay closed until it's set up, and ask again after 30 days.
- A device can be trusted for 30 days, so signing in there doesn't ask each time.
- Ten backup codes stand in for the 6 digits when a phone is lost. Each works once, and never without the
  password. Only a keyed hash is kept.
"""

import re
import uuid
from datetime import UTC, datetime, timedelta

from redis.asyncio import Redis
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import AppError
from app.mail_look import Button, app_url, write
from app.mailer import Mail
from app.modules.accounts.models import BackupCode, TrustedDevice, TwoStep, User
from app.security import ratelimit, tokens, totp

ASK_AGAIN = timedelta(days=30)
TICKET_SECONDS = 600
SETUP_MINUTES = 30
TRIES, TRY_WINDOW = 5, 900


def _now() -> datetime:
    return datetime.now(UTC)


def wrong_code() -> AppError:
    return AppError("two_step_wrong", "That code did not match. Try the newest one.", 400)


async def row(db: AsyncSession, user_id: uuid.UUID, *, lock: bool = False) -> TwoStep | None:
    return await db.get(TwoStep, user_id, with_for_update=lock, populate_existing=lock)


async def is_on(db: AsyncSession, user_id: uuid.UUID) -> bool:
    r = await row(db, user_id)
    return r is not None and r.secret is not None


def is_fresh(at: datetime | None) -> bool:
    return at is not None and _now() - at < ASK_AGAIN


# ---------------------------------------------------------------- setting it up


async def start(db: AsyncSession, user: User) -> str:
    """A new secret, waiting until they prove their app has it. The one in use (if any) keeps working."""
    secret = totp.new_secret()
    r = await row(db, user.id, lock=True)
    if r is None:
        r = TwoStep(user_id=user.id)
        db.add(r)
    r.pending = totp.lock(secret, str(user.id))
    r.pending_at = _now()
    await db.commit()
    return secret


async def confirm(db: AsyncSession, user: User, code: str) -> list[str]:
    """Their app shows the right digits: turn it on (or switch to the new phone). Returns backup codes the first
    time. The caller signs them out everywhere else and commits."""
    r = await row(db, user.id, lock=True)
    if r is None or r.pending is None or r.pending_at is None:
        raise AppError("two_step_start_over", "That took too long. Please start again.", 400)
    if _now() - r.pending_at > timedelta(minutes=SETUP_MINUTES):
        raise AppError("two_step_start_over", "That took too long. Please start again.", 400)
    secret = totp.unlock(r.pending, str(user.id))
    step = totp.matching_step(secret, _digits(code)) if secret else None
    if step is None:
        raise wrong_code()
    first = r.secret is None
    r.secret, r.last_step, r.on_since = r.pending, step, _now()
    r.pending = r.pending_at = None
    return await _fresh_codes(db, user.id) if first else []


async def _fresh_codes(db: AsyncSession, user_id: uuid.UUID) -> list[str]:
    await db.execute(delete(BackupCode).where(BackupCode.user_id == user_id))
    codes = totp.new_backup_codes()
    db.add_all(
        BackupCode(user_id=user_id, code_hash=totp.hash_backup_code(str(user_id), c)) for c in codes
    )
    return codes


async def new_codes(db: AsyncSession, user: User) -> list[str]:
    """Ten new backup codes. All the old ones stop working."""
    codes = await _fresh_codes(db, user.id)
    await db.commit()
    return codes


async def codes_left(db: AsyncSession, user_id: uuid.UUID) -> int:
    q = select(func.count()).where(BackupCode.user_id == user_id, BackupCode.used_at.is_(None))
    return await db.scalar(q) or 0


async def turn_off(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Off the team, or their phone and codes are both gone. The caller commits."""
    for table in (TwoStep, BackupCode, TrustedDevice):
        await db.execute(delete(table).where(table.user_id == user_id))


# ---------------------------------------------------------------- checking a code


def _digits(code: str) -> str:
    return re.sub(r"[\s-]", "", code)


async def check(
    db: AsyncSession, redis: Redis, user: User, code: str, *, backup_ok: bool = True
) -> bool:
    """The right code, or an error. Returns whether it was a backup code. Five tries, then a wait.
    Every try is counted before it's looked at, so many at once can't slip past. The caller commits."""
    key = f"rl:two-step:{user.id}"
    await ratelimit.enforce(redis, key, TRIES, TRY_WINDOW)
    r = await row(db, user.id, lock=True)
    if r is None or r.secret is None:
        raise wrong_code()
    typed = _digits(code).lower()
    backup = False
    if re.fullmatch(r"\d{6}", typed):
        secret = totp.unlock(r.secret, str(user.id))
        step = totp.matching_step(secret, typed, after=r.last_step) if secret else None
        if step is None:
            raise wrong_code()
        r.last_step = step
    else:
        if not backup_ok or not re.fullmatch(r"[a-z0-9]{8}", typed):
            raise wrong_code()
        hashed = totp.hash_backup_code(str(user.id), f"{typed[:4]}-{typed[4:]}")
        found = await db.scalar(
            select(BackupCode)
            .where(
                BackupCode.user_id == user.id,
                BackupCode.code_hash == hashed,
                BackupCode.used_at.is_(None),
            )
            .with_for_update()
        )
        if found is None:
            raise wrong_code()
        found.used_at = _now()
        backup = True
    await ratelimit.clear(redis, key)
    return backup


# ---------------------------------------------------------------- between the password and the code


def _ticket_key(ticket: str) -> str:
    return f"two-step:{tokens.hash_refresh_token(ticket)}"


async def new_ticket(redis: Redis, user: User) -> str:
    """The password was right; the code comes next. Ten minutes, in a cookie only the server reads."""
    raw, _ = tokens.new_refresh_token()
    await redis.set(_ticket_key(raw), f"{user.id}:{user.token_version}", ex=TICKET_SECONDS)
    return raw


async def read_ticket(db: AsyncSession, redis: Redis, ticket: str | None) -> User:
    gone = AppError("two_step_start_over", "That took too long. Please sign in again.", 400)
    raw = await redis.get(_ticket_key(ticket)) if ticket else None
    if raw is None:
        raise gone
    who, version = (raw.decode() if isinstance(raw, bytes) else str(raw)).split(":")
    user = await db.get(User, uuid.UUID(who))
    if user is None or user.token_version != int(version):  # signed out everywhere since
        raise gone
    return user


async def drop_ticket(redis: Redis, ticket: str | None) -> None:
    if ticket:
        await redis.delete(_ticket_key(ticket))


# ---------------------------------------------------------------- trusted devices


async def trust(db: AsyncSession, user_id: uuid.UUID) -> str:
    raw, hashed = tokens.new_refresh_token()
    db.add(TrustedDevice(user_id=user_id, token_hash=hashed))
    return raw


async def trusted_since(db: AsyncSession, user_id: uuid.UUID, raw: str | None) -> datetime | None:
    """When this device last gave a code, if that's still good."""
    if not raw:
        return None
    at = await db.scalar(
        select(TrustedDevice.created_at).where(
            TrustedDevice.user_id == user_id,
            TrustedDevice.token_hash == tokens.hash_refresh_token(raw),
        )
    )
    return at if is_fresh(at) else None


async def sweep(db: AsyncSession) -> int:
    gone = await db.execute(
        delete(TrustedDevice).where(TrustedDevice.created_at < _now() - ASK_AGAIN)
    )
    await db.commit()
    return int(getattr(gone, "rowcount", 0) or 0)


# ---------------------------------------------------------------- emails


def _mail(user: User, subject: str, what: str) -> Mail:
    return write(
        user.email,
        subject,
        subject,
        what,
        "If this was you, nothing more to do. If it wasn't, change your password right away and tell "
        "someone on the Niamind team.",
        Button("It wasn't me", app_url("/auth/forgot")),
        hi=user.display_name,
    )


def on_mail(user: User, *, moved: bool) -> Mail:
    if moved:
        return _mail(
            user,
            "Your two-step sign-in moved to a new phone",
            "Your sign-in codes for Niamind now come from a new authenticator app. The old one no longer works.",
        )
    return _mail(
        user,
        "Two-step sign-in is on",
        "Two-step sign-in was just turned on for your Niamind account.",
    )


def backup_used_mail(user: User, left: int) -> Mail:
    return _mail(
        user,
        "A backup code was used on your Niamind account",
        "Someone just used one of your backup codes, together with your sign-in. "
        f"You have {left} left. You can make new ones on the Team page.",
    )


def new_codes_mail(user: User) -> Mail:
    return _mail(
        user,
        "You have new backup codes",
        "New backup codes were just made for your Niamind account. The old ones no longer work.",
    )


def reset_mail(user: User, by: str) -> Mail:
    return _mail(
        user,
        "Your two-step sign-in was reset",
        f"{by} on the Niamind team reset your two-step sign-in, and you were signed out everywhere. "
        "Sign in again, then set it up from the Team page.",
    )
