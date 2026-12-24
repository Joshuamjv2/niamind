"""Sign in with Google / Apple: the account rules.

Who is who: a person is the pair (provider, subject). Email is a hint, used only to find an
existing account, and only when the provider says the address is verified.

When someone comes back from the provider, exactly one of these happens:

  1. We know this (provider, subject)              -> sign them in.
  2. We do not, and an account has the same email  -> link and sign in, but ONLY because the
     provider vouches for the address. If that account's email was never verified, we assume
     it could have been pre-registered by someone else: the password is removed and all of its
     sessions end (the real owner can set a new password through "forgot password").
  3. We do not, and there is no such account       -> they finish sign-up (handle, 18+, terms),
     with no second trip to the provider.
  4. Link mode (already signed in, from settings)  -> attach it to the signed-in account,
     whatever the emails say.
"""

import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

import httpx
from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.errors import AppError, conflict
from app.ids import uuid7
from app.mail_look import Button, app_url, write
from app.mailer import Mail
from app.modules.accounts import service
from app.modules.accounts.deps import ClientInfo
from app.modules.accounts.models import (
    Consent,
    ConsentKind,
    OAuthIdentity,
    Profile,
    User,
)
from app.modules.accounts.schemas import OAuthCompleteIn
from app.security import oidc, ratelimit, turnstile

log = logging.getLogger(__name__)


class Outcome(StrEnum):
    LOGGED_IN = "ok"
    NEEDS_SIGNUP = "signup"
    LINKED = "linked"
    CODE_NEXT = "code"


@dataclass(frozen=True)
class CallbackResult:
    outcome: Outcome
    return_to: str | None
    session: service.Session_ | None = None
    pending_ticket: str | None = None
    code_ticket: str | None = None  # two-step sign-in: the code comes next
    mail: Mail | None = None


def _now() -> datetime:
    return datetime.now(UTC)


def safe_return_to(value: str | None) -> str | None:
    """Only same-site paths. Anything that could leave the site (//evil.com, https://...) is dropped."""
    if not value or len(value) > 200 or not value.startswith("/") or value.startswith("//"):
        return None
    if "\\" in value or "\n" in value or "\r" in value:
        return None
    return value


def _state_key(state: str) -> str:
    return f"oauth:state:{state}"


def _pending_key(ticket: str) -> str:
    return f"oauth:pending:{ticket}"


# ------------------------------------------------------------------ step 1: send them to the provider


async def start(
    redis: Redis,
    provider: oidc.Provider,
    *,
    mode: str = "login",
    user_id: str | None = None,
    return_to: str | None = None,
) -> tuple[str, str]:
    """Returns (url to send the browser to, state). The state is also set as a cookie by the route."""
    s = get_settings()
    state, nonce, verifier = oidc.new_secret(), oidc.new_secret(24), oidc.new_secret(48)
    record = {
        "provider": provider.id,
        "nonce": nonce,
        "verifier": verifier,
        "mode": mode,
        "user_id": user_id,
        "return_to": safe_return_to(return_to),
    }
    await redis.set(_state_key(state), json.dumps(record), ex=s.oauth_state_ttl_seconds)
    return oidc.authorize_url(provider, state=state, nonce=nonce, verifier=verifier), state


# ------------------------------------------------------------------ step 2: they come back


async def handle_callback(
    db: AsyncSession,
    redis: Redis,
    http: httpx.AsyncClient,
    provider: oidc.Provider,
    client: ClientInfo,
    *,
    state: str | None,
    code: str | None,
    provider_error: str | None,
    browser_state: str | None,
) -> CallbackResult:
    if not state:
        raise oidc.OidcError("oauth_state", "missing state")
    raw = await redis.getdel(_state_key(state))  # one use only
    if raw is None:
        raise oidc.OidcError("oauth_state", "unknown or already used state")
    record: dict[str, Any] = json.loads(raw)
    # the browser that comes back must be the one that left (blocks login CSRF)
    if not browser_state or browser_state != state or record["provider"] != provider.id:
        raise oidc.OidcError("oauth_state", "state does not belong to this browser")
    return_to = record.get("return_to")
    if provider_error:
        raise oidc.OidcError("oauth_denied", provider_error)
    if not code:
        raise oidc.OidcError("oauth_failed", "no code")

    id_token = await oidc.exchange_code(http, provider, code=code, verifier=record["verifier"])
    identity = await oidc.verify_id_token(http, provider, id_token, nonce=record["nonce"])

    if record["mode"] == "link":
        return await _link_to_signed_in(db, record["user_id"], identity, return_to)
    return await _sign_in(db, redis, identity, client, return_to)


async def _identity_row(db: AsyncSession, provider: str, subject: str) -> OAuthIdentity | None:
    return (
        await db.execute(
            select(OAuthIdentity).where(
                OAuthIdentity.provider == provider, OAuthIdentity.subject == subject
            )
        )
    ).scalar_one_or_none()


async def _sign_in(
    db: AsyncSession,
    redis: Redis,
    identity: oidc.Identity,
    client: ClientInfo,
    return_to: str | None,
) -> CallbackResult:
    # 1. a person we already know
    known = await _identity_row(db, identity.provider, identity.subject)
    if known is not None:
        user = await db.get(User, known.user_id)
        if user is None:  # cannot happen (cascade), but never sign in nobody
            raise oidc.OidcError("oauth_failed", "identity without a user")
        service.check_can_sign_in(user)
        known.last_login_at = _now()
        session = await service.finish_sign_in(db, redis, user, client)
        await db.commit()
        return _signed_in(session, return_to)

    # Everything below trusts the email, so the provider must vouch for it.
    if not identity.email or not identity.email_verified:
        raise oidc.OidcError("oauth_email_unverified", "provider email missing or unverified")

    # 2. same email as an existing account
    local = await service.get_user_by_email(db, identity.email)
    if local is not None:
        return await _link_by_email(db, redis, local, identity, client, return_to)

    # 3. brand new: park the verified facts and let them finish sign-up
    ticket = oidc.new_secret()
    pending = {"provider": identity.provider, "subject": identity.subject, "email": identity.email}
    await redis.set(
        _pending_key(ticket), json.dumps(pending), ex=get_settings().oauth_pending_ttl_seconds
    )
    return CallbackResult(Outcome.NEEDS_SIGNUP, return_to, pending_ticket=ticket)


async def _link_by_email(
    db: AsyncSession,
    redis: Redis,
    local: User,
    identity: oidc.Identity,
    client: ClientInfo,
    return_to: str | None,
) -> CallbackResult:
    service.check_can_sign_in(local)
    already = (
        await db.execute(
            select(OAuthIdentity).where(
                OAuthIdentity.user_id == local.id, OAuthIdentity.provider == identity.provider
            )
        )
    ).scalar_one_or_none()
    if already is not None:  # a different Google account is attached to this person already
        raise oidc.OidcError("oauth_conflict", "another account of this provider is linked")

    if local.email_verified_at is None:
        # The email on this account was never proven. Someone could have registered it with a
        # password they know, waiting for the real owner. The provider has now proven who owns
        # the address, so the owner takes over and everything the earlier sign-up set up dies.
        local.email_verified_at = _now()
        local.password_hash = None
        await service.drop_spare_key(db, local)
        await service.revoke_all(db, local)

    db.add(
        OAuthIdentity(
            user_id=local.id,
            provider=identity.provider,
            subject=identity.subject,
            email=identity.email,
            last_login_at=_now(),
        )
    )
    session = await service.finish_sign_in(db, redis, local, client)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise oidc.OidcError("oauth_failed", "link raced with another request") from None
    mail = _linked_mail(local.email, identity.provider)
    return _signed_in(session, return_to, mail)


def _signed_in(
    session: service.Session_ | service.CodeNext, return_to: str | None, mail: Mail | None = None
) -> CallbackResult:
    if isinstance(session, service.CodeNext):
        return CallbackResult(Outcome.CODE_NEXT, return_to, code_ticket=session.ticket, mail=mail)
    return CallbackResult(Outcome.LOGGED_IN, return_to, session=session, mail=mail)


def _linked_mail(to: str, provider: str) -> Mail:
    name = provider.capitalize()
    return write(
        to,
        f"{name} was added to your Niamind account",
        f"{name} was added",
        f"You can now sign in to Niamind with {name}.",
        "If this wasn't you, change your password, then remove it under Settings.",
        Button("It wasn't me", app_url("/auth/forgot")),
    )


async def _link_to_signed_in(
    db: AsyncSession, user_id: str | None, identity: oidc.Identity, return_to: str | None
) -> CallbackResult:
    user = await db.get(User, user_id) if user_id else None
    if user is None:
        raise oidc.OidcError("oauth_failed", "link without a user")
    service.check_can_sign_in(user)
    known = await _identity_row(db, identity.provider, identity.subject)
    if known is not None:
        if known.user_id != user.id:
            raise oidc.OidcError("oauth_conflict", "that account belongs to someone else here")
        return CallbackResult(Outcome.LINKED, return_to)  # already linked: nothing to do
    existing_same_provider = (
        await db.execute(
            select(OAuthIdentity).where(
                OAuthIdentity.user_id == user.id, OAuthIdentity.provider == identity.provider
            )
        )
    ).scalar_one_or_none()
    if existing_same_provider is not None:
        raise oidc.OidcError("oauth_conflict", "you already linked an account of this provider")
    db.add(
        OAuthIdentity(
            user_id=user.id,
            provider=identity.provider,
            subject=identity.subject,
            email=identity.email,
        )
    )
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise oidc.OidcError("oauth_failed", "link raced with another request") from None
    return CallbackResult(
        Outcome.LINKED, return_to, mail=_linked_mail(user.email, identity.provider)
    )


# ------------------------------------------------------------------ step 3: finishing a new account


async def read_pending(redis: Redis, ticket: str | None) -> dict[str, str]:
    expired = AppError(
        "oauth_pending_expired", "That sign-in took too long. Please start again.", 400
    )
    if not ticket:
        raise expired
    try:
        raw = await redis.get(_pending_key(ticket))
    except RedisError:
        log.exception("redis unavailable while reading a pending sign-up")
        raise expired from None
    if raw is None:
        raise expired
    data: dict[str, str] = json.loads(raw)
    return data


async def complete_signup(
    db: AsyncSession,
    redis: Redis,
    ticket: str | None,
    data: OAuthCompleteIn,
    client: ClientInfo,
) -> service.Session_:
    s = get_settings()
    await ratelimit.enforce(redis, f"rl:oauth-complete:{client.ip}", 100, 3600)
    await turnstile.require(data.turnstile_token, client.ip)
    pending = await read_pending(redis, ticket)  # the ticket stays valid if the handle is taken

    if msg := await service.handle_problem(db, data.handle):
        raise AppError(
            "handle_taken", msg, 409, details={"fields": [{"field": "handle", "message": msg}]}
        )
    service.check_name(data.display_name, data.handle)
    email = pending["email"]
    if await service.get_user_by_email(db, email):
        # someone registered this address while they were choosing a handle
        raise conflict(
            "email_taken", "That email already has an account. Sign in, then link it from Settings."
        )

    user = User(
        id=uuid7(),
        email=email,
        email_verified_at=_now(),  # the provider verified it
        password_hash=None,
        handle=data.handle,
        display_name=data.display_name or data.handle,
        timezone=s.default_timezone,
    )
    user.profile = Profile()
    db.add(user)
    await db.flush()
    db.add_all(
        [
            Consent(user_id=user.id, kind=ConsentKind.ADULT_18, version="18+"),
            Consent(
                user_id=user.id,
                kind=ConsentKind.TERMS,
                version=data.terms_version or s.terms_version,
            ),
            OAuthIdentity(
                user_id=user.id,
                provider=pending["provider"],
                subject=pending["subject"],
                email=email,
                last_login_at=_now(),
            ),
        ]
    )
    session = await service.open_session(db, user, client)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        name = str(exc.orig)
        if "uq_users_handle" in name:
            raise conflict("handle_taken", "That handle is taken.") from None
        if "uq_users_email" in name:
            raise conflict("email_taken", "That email already has an account.") from None
        raise conflict("oauth_conflict", "That sign-in was already used.") from None
    assert ticket
    await redis.delete(_pending_key(ticket))
    return session


# ------------------------------------------------------------------ settings: linked accounts


async def list_identities(db: AsyncSession, user: User) -> list[OAuthIdentity]:
    rows = await db.execute(
        select(OAuthIdentity)
        .where(OAuthIdentity.user_id == user.id)
        .order_by(OAuthIdentity.created_at)
    )
    return list(rows.scalars())


async def unlink(db: AsyncSession, user: User, provider_id: str) -> None:
    identities = await list_identities(db, user)
    target = next((i for i in identities if i.provider == provider_id), None)
    if target is None:
        raise AppError("not_found", "That account is not linked.", 404)
    methods_left = (len(identities) - 1) + (1 if user.password_hash else 0)
    if methods_left < 1:
        raise AppError(
            "last_sign_in_method",
            "This is the only way you can sign in. Create a password first (use Forgot password), then remove it.",
            400,
        )
    await db.delete(target)
    await db.commit()
