"""Account rules: sign-up, sign-in, rotating sessions, password changes, emailed codes.

Services commit their own transaction. Routes stay thin and never touch tables directly.
"""

import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.errors import AppError, conflict, forbidden, unauthenticated
from app.ids import uuid7
from app.mail_look import Button, Code, Small, app_url, write
from app.mailer import Mail
from app.modules.accounts import devices, two_step
from app.modules.accounts.deps import ClientInfo
from app.modules.accounts.models import (
    AuthChallenge,
    ChallengePurpose,
    Consent,
    ConsentKind,
    KnownDevice,
    Profile,
    RefreshToken,
    TrustedDevice,
    User,
    UserStatus,
)
from app.modules.accounts.schemas import ProfilePatch, SignupIn
from app.modules.journal.models import JournalCopy
from app.modules.push.models import PushDevice
from app.security import breach, disposable, passwords, ratelimit, tokens, turnstile

log = logging.getLogger(__name__)


# someone who deletes their account can still change their mind this long, by signing in
CHANGE_OF_MIND = timedelta(days=7)


def _now() -> datetime:
    return datetime.now(UTC)


def field_error(field: str, message: str) -> AppError:
    return AppError(
        "validation_error",
        "Some of that needs another look.",
        422,
        details={"fields": [{"field": field, "message": message}]},
    )


@dataclass(frozen=True)
class Session_:
    """What a client receives after signing in: an access token now, a refresh token for its cookie."""

    user: User
    access_token: str
    expires_in: int
    refresh_token: str
    refresh_id: uuid.UUID
    device: str  # its cookie: which browser this is
    mail: Mail | None = None  # "was this you?", for a sign-in on a new one


# ---------------------------------------------------------------- sessions


async def open_session(
    db: AsyncSession,
    user: User,
    client: ClientInfo,
    *,
    family_id: uuid.UUID | None = None,
    two_step_at: datetime | None = None,
    signing_in: bool = False,
) -> Session_:
    device, new = await devices.remember(db, user, client)
    s = get_settings()
    raw, hashed = tokens.new_refresh_token()
    token_id = uuid7()
    db.add(
        RefreshToken(
            id=token_id,
            user_id=user.id,
            family_id=family_id or uuid7(),
            token_hash=hashed,
            user_agent=(client.user_agent or "")[:256] or None,
            expires_at=_now() + timedelta(days=s.refresh_token_days),
            two_step_at=two_step_at,
            device_hash=tokens.hash_refresh_token(device),
        )
    )
    access, ttl = tokens.create_access_token(user.id, user.token_version, two_step_at=two_step_at)
    return Session_(
        user=user,
        access_token=access,
        expires_in=ttl,
        refresh_token=raw,
        refresh_id=token_id,
        device=device,
        mail=devices.new_device_mail(user, client) if new and signing_in else None,
    )


@dataclass(frozen=True)
class CodeNext:
    """Right so far, but this account has two-step sign-in and this device isn't trusted: the code comes next."""

    ticket: str


async def finish_sign_in(
    db: AsyncSession, redis: Redis, user: User, client: ClientInfo
) -> Session_ | CodeNext:
    """However they proved who they are (password, Google, Apple): a session, or the second step first."""
    since: datetime | None = None
    if await two_step.is_on(db, user.id):
        since = await two_step.trusted_since(db, user.id, client.trusted)
        if since is None:
            return CodeNext(await two_step.new_ticket(redis, user))
    return await open_session(db, user, client, two_step_at=since, signing_in=True)


async def revoke_family(db: AsyncSession, family_id: uuid.UUID) -> None:
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=_now())
    )


async def revoke_all(db: AsyncSession, user: User) -> None:
    """Sign the person out everywhere: refresh tokens die, and so do access tokens already issued."""
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=_now())
    )
    # and no more notifications there; a device that's still signed in asks for them again by itself
    await db.execute(delete(PushDevice).where(PushDevice.user_id == user.id))
    # and every device gives its two-step code again
    await db.execute(delete(TrustedDevice).where(TrustedDevice.user_id == user.id))
    user.token_version += 1


def goes_at(user: User) -> datetime:
    """When an account someone asked to delete is gone for good."""
    return (user.deletion_requested_at or _now()) + CHANGE_OF_MIND


def check_can_sign_in(user: User) -> None:
    if user.status == UserStatus.PENDING_DELETION:
        raise AppError(
            "account_pending_deletion",
            "This account is being deleted.",
            403,
            details={"goes_at": goes_at(user).isoformat()},
        )
    if user.status != UserStatus.ACTIVE:
        raise forbidden("This account cannot sign in right now.")


# ---------------------------------------------------------------- sign-up


async def get_user_by_email(db: AsyncSession, email: str) -> User | None:
    return (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()


async def handle_problem(db: AsyncSession, handle: str) -> str | None:
    if not passwords.HANDLE_RE.match(handle):
        return "Handles are 3 to 20 characters: letters, numbers and underscores."
    if passwords.is_kept(handle):
        return "That handle is kept for the Niamind team."
    taken = (await db.execute(select(User.id).where(User.handle == handle))).first()
    return "That handle is taken." if taken else None


def check_name(name: str | None, handle: str) -> None:
    """Only Niamind's own accounts can be called Niamind."""
    if name and passwords.sounds_like_us(name) and not passwords.is_ours(handle):
        raise field_error("display_name", "That name is kept for the Niamind team.")


async def password_issue(password: str, *, email: str, handle: str) -> str | None:
    """A gentle message if the password cannot be used (too weak, or known from a data leak)."""
    if msg := passwords.password_problem(password, email=email, handle=handle):
        return msg
    if get_settings().check_breached_passwords and await breach.is_breached(password):
        return "That password has appeared in a data leak. Please choose a different one."
    return None


def password_changed_mail(user: User) -> Mail:
    return write(
        user.email,
        "Your Niamind password was changed",
        "Your password was changed",
        "You were signed out everywhere else. If this was you, nothing more to do.",
        'If it wasn\'t, use "Forgot password" right away to take your account back.',
        Button("It wasn't me", app_url("/auth/forgot")),
        hi=user.display_name,
    )


async def watch_signups(redis: Redis) -> None:
    """Many more people than usual joining within an hour, from anywhere: the team gets an email, once an hour.
    Nobody is stopped: it may be a church that just heard about us, or it may be bots."""
    try:
        so_far, _ = await ratelimit.hit(redis, "rl:signup:all", 3600)
    except RedisError:
        return
    if so_far == get_settings().signups_worth_a_look:
        log.error("unusually many sign-ups: %d in the last hour", so_far)


async def signup(
    db: AsyncSession, redis: Redis, data: SignupIn, client: ClientInfo
) -> tuple[Session_, Mail | None]:
    s = get_settings()
    await ratelimit.enforce(redis, f"rl:signup:ip:{client.ip}", s.signup_per_ip_per_hour, 3600)
    await turnstile.require(data.turnstile_token, client.ip)

    if s.block_disposable_emails and disposable.is_disposable(data.email):
        raise field_error("email", "Please use an email address you keep, not a temporary one.")
    if msg := await password_issue(data.password, email=data.email, handle=data.handle):
        raise field_error("password", msg)
    if msg := await handle_problem(db, data.handle):
        raise AppError(
            "handle_taken", msg, 409, details={"fields": [{"field": "handle", "message": msg}]}
        )
    check_name(data.display_name, data.handle)
    if await get_user_by_email(db, data.email):
        raise conflict("email_taken", "That email already has an account. Try signing in.")

    user = User(
        id=uuid7(),
        email=data.email,
        password_hash=await passwords.hash_password(data.password),
        handle=data.handle,
        display_name=data.display_name or data.handle,
        timezone=s.default_timezone,
    )
    user.profile = Profile()
    db.add(user)
    await (
        db.flush()
    )  # the user row must exist before rows that point at it (no relationships declared)
    version = data.terms_version or s.terms_version
    db.add_all(
        [
            Consent(user_id=user.id, kind=ConsentKind.ADULT_18, version="18+"),
            Consent(user_id=user.id, kind=ConsentKind.TERMS, version=version),
        ]
    )
    await watch_signups(redis)
    session = await open_session(db, user, client)
    mail = await _new_code_mail(db, user.email, ChallengePurpose.VERIFY_EMAIL)
    try:
        await db.commit()
    except IntegrityError as exc:  # two sign-ups raced past the checks above
        await db.rollback()
        name = str(exc.orig)
        if "uq_users_handle" in name:
            raise conflict("handle_taken", "That handle is taken.") from None
        if "uq_users_email" in name:
            raise conflict(
                "email_taken", "That email already has an account. Try signing in."
            ) from None
        raise
    return session, mail


# ---------------------------------------------------------------- sign-in


def _login_keys(email: str, ip: str) -> tuple[str, str]:
    return f"rl:login:fail:{email}:{ip}", f"rl:login:ip:{ip}"


async def login(
    db: AsyncSession,
    redis: Redis,
    email: str,
    password: str,
    client: ClientInfo,
    *,
    keep: bool = False,
) -> Session_ | CodeNext:
    s = get_settings()
    fail_key, ip_key = _login_keys(email, client.ip)
    acct_key = f"rl:login:acct:{email}"
    await ratelimit.enforce(redis, ip_key, s.ip_login_max_attempts, s.login_window_seconds)
    await ratelimit.ensure_below(redis, fail_key, s.login_max_failures)
    # guessing at one account from many addresses: slow everyone down for a while
    await ratelimit.ensure_below(redis, acct_key, s.login_account_max_failures)

    user = await get_user_by_email(db, email)
    if user is None or user.password_hash is None:
        # unknown email, or an account that only signs in with Google/Apple: same answer, same timing
        await passwords.burn_verify(password)
        ok = False
    else:
        ok = await passwords.verify_password(user.password_hash, password)
    if not ok or user is None or user.password_hash is None:
        await ratelimit.record_failure(redis, fail_key, s.login_window_seconds)
        await ratelimit.record_failure(redis, acct_key, s.login_window_seconds)
        raise AppError(
            "invalid_credentials", "That did not match. Please check and try again.", 401
        )

    if keep and user.status == UserStatus.PENDING_DELETION:  # they changed their mind
        user.status, user.deletion_requested_at = UserStatus.ACTIVE, None
    check_can_sign_in(user)
    await ratelimit.clear(redis, fail_key)
    if passwords.needs_rehash(user.password_hash):
        user.password_hash = await passwords.hash_password(password)
    user.last_seen_at = _now()
    session = await finish_sign_in(db, redis, user, client)
    await db.commit()
    return session


# the answer with the new token can get lost (a weak signal, a page closed at that moment): the old one still
# works this long after it was swapped, or people would be signed out for having a bad connection
SWAP_LEEWAY = timedelta(seconds=60)


async def _just_swapped(db: AsyncSession, row: RefreshToken) -> bool:
    if row.replaced_by is None or row.revoked_at is None or row.revoked_at < _now() - SWAP_LEEWAY:
        return False
    # and not signed out since
    alive = select(RefreshToken.id).where(
        RefreshToken.family_id == row.family_id, RefreshToken.revoked_at.is_(None)
    )
    return await db.scalar(alive.limit(1)) is not None


async def refresh(db: AsyncSession, raw_token: str | None, client: ClientInfo) -> Session_:
    if not raw_token:
        raise unauthenticated()
    row = (
        await db.execute(
            select(RefreshToken)
            .where(RefreshToken.token_hash == tokens.hash_refresh_token(raw_token))
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is None:
        raise unauthenticated()
    if row.revoked_at is not None and not await _just_swapped(db, row):
        if row.replaced_by is not None:
            # A token that was already swapped for a new one is being used again: assume it was stolen
            # and end the whole family, so neither the thief nor the owner keeps a session.
            await revoke_family(db, row.family_id)
            await db.commit()
        raise unauthenticated()
    if row.expires_at <= _now():
        raise unauthenticated()
    user = await db.get(User, row.user_id)
    if user is None:
        raise unauthenticated()
    check_can_sign_in(user)

    session = await open_session(
        db, user, client, family_id=row.family_id, two_step_at=row.two_step_at
    )
    if row.revoked_at is None:
        row.revoked_at = _now()
        row.replaced_by = session.refresh_id
    await db.commit()
    return session


async def logout(db: AsyncSession, raw_token: str | None) -> None:
    if not raw_token:
        return
    row = (
        await db.execute(
            select(RefreshToken).where(
                RefreshToken.token_hash == tokens.hash_refresh_token(raw_token)
            )
        )
    ).scalar_one_or_none()
    if row is not None:
        await revoke_family(db, row.family_id)
        await db.commit()


# ---------------------------------------------------------------- where you're signed in


async def _live(db: AsyncSession, user: User) -> list[RefreshToken]:
    q = select(RefreshToken).where(
        RefreshToken.user_id == user.id,
        RefreshToken.revoked_at.is_(None),
        RefreshToken.expires_at > _now(),
    )
    return list(await db.scalars(q.order_by(RefreshToken.created_at.desc())))


async def _this_one(db: AsyncSession, user: User, raw_token: str | None) -> RefreshToken | None:
    if not raw_token:
        return None
    hashed = tokens.hash_refresh_token(raw_token)
    return await db.scalar(
        select(RefreshToken).where(
            RefreshToken.token_hash == hashed, RefreshToken.user_id == user.id
        )
    )


def _same_device(a: RefreshToken, b: RefreshToken | None) -> bool:
    return b is not None and (
        a.family_id == b.family_id or (a.device_hash is not None and a.device_hash == b.device_hash)
    )


async def sessions(
    db: AsyncSession, user: User, raw_token: str | None
) -> list[tuple[RefreshToken, bool]]:
    """One per phone or browser, last used first, and which is this one (always at the top)."""
    here = await _this_one(db, user, raw_token)
    out: list[tuple[RefreshToken, bool]] = []
    for t in await _live(db, user):
        if not any(_same_device(t, kept) for kept, _ in out):
            out.append((t, _same_device(t, here)))
    return sorted(out, key=lambda x: not x[1])


async def end_sessions(
    db: AsyncSession, user: User, raw_token: str | None, only: list[uuid.UUID] | None
) -> None:
    """Sign out some phones or browsers, or all but this one. It stops at once, not when its token runs out:
    every access token dies, and the ones still signed in quietly get a new one."""
    here = await _this_one(db, user, raw_token)
    live = await _live(db, user)
    if only is None:
        going = [t for t in live if not _same_device(t, here)]
    else:
        picked = [t for t in live if t.family_id in only]
        if not picked:
            raise AppError("not_found", "It's already signed out.", 404)
        going = [t for t in live if any(_same_device(t, one) for one in picked)]
    for t in going:
        await revoke_family(db, t.family_id)
    # if it comes back, that's a new sign-in and worth an email
    gone = {t.device_hash for t in going if t.device_hash and not _same_device(t, here)}
    await db.execute(
        delete(KnownDevice).where(KnownDevice.user_id == user.id, KnownDevice.device_hash.in_(gone))
    )
    # notifications and "don't ask here" aren't tied to one sign-in, so they go for all; the devices still
    # signed in ask for notifications again by themselves
    await db.execute(delete(PushDevice).where(PushDevice.user_id == user.id))
    await db.execute(delete(TrustedDevice).where(TrustedDevice.user_id == user.id))
    user.token_version += 1
    await db.commit()


async def logout_everywhere(db: AsyncSession, user: User) -> None:
    await revoke_all(db, user)
    await db.commit()


# ---------------------------------------------------------------- passwords


async def check_password(user: User, password: str, redis: Redis) -> None:
    """Is this really their password? For someone already signed in; a few misses, then a wait."""
    s = get_settings()
    key = f"rl:pwchange:{user.id}"
    if user.password_hash is None:
        raise AppError(
            "no_password",
            'This account signs in with Google or Apple. Use "Forgot password" to create a password.',
            400,
        )
    await ratelimit.ensure_below(redis, key, s.login_max_failures)
    if not await passwords.verify_password(user.password_hash, password):
        await ratelimit.record_failure(redis, key, s.login_window_seconds)
        raise AppError("invalid_credentials", "That is not your current password.", 401)
    await ratelimit.clear(redis, key)


async def drop_spare_key(db: AsyncSession, user: User) -> None:
    """The old password locked a spare key to their journal's copy; the new one can't open it."""
    await db.execute(
        update(JournalCopy)
        .where(JournalCopy.user_id == user.id)
        .values(spare_salt=None, spare_rounds=None, spare_wrapped=None)
    )


async def change_password(
    db: AsyncSession, user: User, current: str, new: str, client: ClientInfo, redis: Redis
) -> tuple[Session_, Mail]:
    await check_password(user, current, redis)
    if msg := await password_issue(new, email=user.email, handle=user.handle):
        raise field_error("new_password", msg)
    user.password_hash = await passwords.hash_password(new)
    user.password_changed_at = _now()
    await drop_spare_key(db, user)
    await revoke_all(db, user)
    await devices.forget_all(db, user.id)  # all but this one, which open_session puts back
    # this device stays signed in, its second step included
    session = await open_session(db, user, client, two_step_at=user.two_step_at)
    await db.commit()
    return session, password_changed_mail(user)


# ---------------------------------------------------------------- emailed codes


def code_mail(to: str, code: str) -> Mail:
    return write(
        to,
        "Your Niamind code",
        "Your code",
        Code(code),
        f"It works for {get_settings().code_ttl_minutes} minutes.",
        Small("If this wasn't you, you can ignore this email."),
    )


def reset_code_mail(to: str, code: str) -> Mail:
    return write(
        to,
        "Reset your Niamind password",
        "Your reset code",
        Code(code),
        f"It works for {get_settings().code_ttl_minutes} minutes.",
        Small("If you didn't ask for this, ignore this email. Your password hasn't changed."),
    )


def journal_lock_mail(to: str, code: str) -> Mail:
    return write(
        to,
        "Take the lock off your journal",
        "Your code",
        Code(code),
        f"It takes the lock off your journal. It works for {get_settings().code_ttl_minutes} minutes.",
        Small("If you didn't ask for this, someone may be signed in as you: change your password."),
    )


async def journal_code_mail(db: AsyncSession, redis: Redis, user: User) -> Mail:
    await ratelimit.enforce(
        redis, f"rl:journal-code:{user.id}", get_settings().code_requests_per_hour, 3600
    )
    mail = await _new_code_mail(db, user.email, ChallengePurpose.JOURNAL_LOCK)
    await db.commit()
    return mail


async def _new_code_mail(db: AsyncSession, email: str, purpose: ChallengePurpose) -> Mail:
    """Replace any live code for this email and purpose with a fresh one. Caller commits."""
    s = get_settings()
    # two asks in the same instant (a double tap, a bot): one after the other, and the last code counts
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtext(f"code:{purpose}:{email}"))))
    await db.execute(
        delete(AuthChallenge).where(
            AuthChallenge.email == email,
            AuthChallenge.purpose == purpose,
            AuthChallenge.consumed_at.is_(None),
        )
    )
    code = tokens.new_code()
    db.add(
        AuthChallenge(
            email=email,
            purpose=purpose,
            code_hash=tokens.hash_code(email, purpose, code),
            expires_at=_now() + timedelta(minutes=s.code_ttl_minutes),
        )
    )
    if purpose == ChallengePurpose.VERIFY_EMAIL:
        return code_mail(email, code)
    if purpose == ChallengePurpose.JOURNAL_LOCK:
        return journal_lock_mail(email, code)
    return reset_code_mail(email, code)


async def _consume_code(db: AsyncSession, email: str, purpose: ChallengePurpose, code: str) -> None:
    s = get_settings()
    bad = AppError("code_invalid", "That code did not work. Ask for a new one and try again.", 400)
    row = (
        await db.execute(
            select(AuthChallenge)
            .where(
                AuthChallenge.email == email,
                AuthChallenge.purpose == purpose,
                AuthChallenge.consumed_at.is_(None),
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if row is None or row.expires_at <= _now() or row.attempts >= s.code_max_attempts:
        raise bad
    if not tokens.codes_match(row.code_hash, email, purpose, code):
        row.attempts += 1
        await db.commit()
        raise bad
    row.consumed_at = _now()


async def request_email_code(
    db: AsyncSession, redis: Redis, user: User, *, if_needed: bool = False
) -> Mail | None:
    """`if_needed`: only when the last one can't be used any more (or won't be for much longer)."""
    s = get_settings()
    if user.email_verified_at is not None:
        return None
    if if_needed and await db.scalar(
        select(AuthChallenge.id).where(
            AuthChallenge.email == user.email,
            AuthChallenge.purpose == ChallengePurpose.VERIFY_EMAIL,
            AuthChallenge.consumed_at.is_(None),
            AuthChallenge.expires_at > _now() + timedelta(minutes=3),
            AuthChallenge.attempts < s.code_max_attempts,
        )
    ):
        return None
    await ratelimit.enforce(redis, f"rl:code:{user.id}", s.code_requests_per_hour, 3600)
    mail = await _new_code_mail(db, user.email, ChallengePurpose.VERIFY_EMAIL)
    await db.commit()
    return mail


async def correct_email(db: AsyncSession, redis: Redis, user: User, email: str) -> Mail:
    """They mistyped it when they signed up: another address, and a code to it. Only until one is confirmed."""
    s = get_settings()
    if user.email_verified_at is not None:
        raise conflict("already_confirmed", "Your email is already confirmed.")
    await ratelimit.enforce(redis, f"rl:code:{user.id}", s.code_requests_per_hour, 3600)
    if s.block_disposable_emails and disposable.is_disposable(email):
        raise field_error("email", "Please use an email address you keep, not a temporary one.")
    taken = conflict("email_taken", "That email already has an account. Try signing in.")
    other = await get_user_by_email(db, email)
    if other is not None and other.id != user.id:
        raise taken
    # a code still on its way to the old address must not work for the account any more
    await db.execute(delete(AuthChallenge).where(AuthChallenge.email == user.email))
    user.email = email
    mail = await _new_code_mail(db, email, ChallengePurpose.VERIFY_EMAIL)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise taken from None
    return mail


async def verify_email(db: AsyncSession, user: User, code: str) -> User:
    if user.email_verified_at is None:
        await _consume_code(db, user.email, ChallengePurpose.VERIFY_EMAIL, code)
        user.email_verified_at = _now()
        await db.commit()
    return user


async def forgot_password(
    db: AsyncSession,
    redis: Redis,
    email: str,
    client: ClientInfo,
) -> Mail | None:
    """Always looks the same from outside. Only sends a code if the account exists."""
    s = get_settings()
    await ratelimit.enforce(redis, f"rl:forgot:ip:{client.ip}", s.forgot_per_ip_per_hour, 3600)
    await ratelimit.enforce(redis, f"rl:forgot:email:{email}", s.code_requests_per_hour, 3600)
    user = await get_user_by_email(db, email)
    if user is None or user.status != UserStatus.ACTIVE:
        return None
    mail = await _new_code_mail(db, email, ChallengePurpose.RESET_PASSWORD)
    await db.commit()
    return mail


async def reset_password(
    db: AsyncSession, email: str, code: str, new_password: str, client: ClientInfo
) -> tuple[Mail, str]:
    """Returns the email to send, and the cookie for this browser: they just proved the inbox is theirs, so
    signing in here next isn't news. Everywhere else is."""
    user = await get_user_by_email(db, email)
    if user is None:
        await passwords.burn_verify(new_password)
        raise AppError(
            "code_invalid", "That code did not work. Ask for a new one and try again.", 400
        )
    if msg := await password_issue(new_password, email=email, handle=user.handle):
        raise field_error("new_password", msg)
    await _consume_code(db, email, ChallengePurpose.RESET_PASSWORD, code)
    user.password_hash = await passwords.hash_password(new_password)
    user.password_changed_at = _now()
    await drop_spare_key(db, user)
    if user.email_verified_at is None:
        user.email_verified_at = _now()  # they just proved they own the inbox
    await revoke_all(db, user)
    await devices.forget_all(db, user.id)
    device, _ = await devices.remember(db, user, client)
    await db.commit()
    return password_changed_mail(user), device


# ---------------------------------------------------------------- profile


async def update_profile(db: AsyncSession, user: User, patch: ProfilePatch) -> User:
    fields = patch.model_dump(exclude_unset=True)
    if "display_name" in fields and fields["display_name"] is not None:
        if fields["display_name"] != user.display_name:
            check_name(fields["display_name"], user.handle)
        user.display_name = fields["display_name"]
    if fields.get("timezone"):
        user.timezone = fields["timezone"]
    if fields.get("posts_shareable") is not None:
        user.profile.posts_shareable = fields["posts_shareable"]
    for name in ("bio", "about", "link", "avatar_drawn"):
        if name in fields:
            setattr(
                user.profile, name, fields[name] if name == "avatar_drawn" else (fields[name] or "")
            )
    await db.commit()
    await db.refresh(user, attribute_names=["profile"])
    return user
