from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_session
from app.errors import AppError, forbidden, unauthenticated
from app.modules.accounts import two_step
from app.modules.accounts.cookies import DEVICE_COOKIE, TRUSTED_COOKIE
from app.modules.accounts.models import User, UserStatus
from app.net import resolve_client_ip
from app.security.passwords import is_ours
from app.security.tokens import InvalidToken, decode_access_token

_bearer = HTTPBearer(auto_error=False)

Session = Annotated[AsyncSession, Depends(get_session)]


@dataclass(frozen=True)
class ClientInfo:
    ip: str
    user_agent: str | None
    trusted: str | None = None  # the "don't ask here for 30 days" cookie
    device: str | None = None  # which browser this is


def client_info(request: Request) -> ClientInfo:
    s = get_settings()
    ip = resolve_client_ip(
        request.client.host if request.client else None,
        request.headers.get("x-forwarded-for"),
        request.headers.get("cf-connecting-ip"),
        trusted=s.trusted_proxy_cidrs,
        behind_cloudflare=s.behind_cloudflare,
    )
    return ClientInfo(
        ip=ip,
        user_agent=request.headers.get("user-agent"),
        trusted=request.cookies.get(TRUSTED_COOKIE),
        device=request.cookies.get(DEVICE_COOKIE),
    )


Client = Annotated[ClientInfo, Depends(client_info)]


async def get_current_user(
    session: Session,
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User:
    if creds is None:
        raise unauthenticated()
    try:
        claims = decode_access_token(creds.credentials)
    except InvalidToken:
        raise unauthenticated() from None
    user = await session.get(User, claims.user_id)
    if user is None or claims.version != user.token_version:
        raise unauthenticated()
    if user.status == UserStatus.PENDING_DELETION:
        raise AppError("account_pending_deletion", "This account is being deleted.", 403)
    if user.status != UserStatus.ACTIVE:
        raise forbidden("This account cannot be used right now.")
    team_open = user.is_staff and (
        not get_settings().team_two_step
        or (two_step.is_fresh(claims.two_step_at) and await two_step.is_on(session, user.id))
    )
    user.signed_in(claims.two_step_at, team_open)
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def get_confirmed_user(user: CurrentUser) -> User:
    """For when we send an email to someone else for them: theirs has to be real, or anyone could send mail in our
    name. The app asks for the 6 digits and then does it by itself. Everything else only reminds them. Niamind's own accounts are made by the team, so theirs is known."""
    if user.email_verified_at is None and not is_ours(user.handle):
        raise AppError("confirm_email", "Confirm your email first.", 403)
    return user


ConfirmedUser = Annotated[User, Depends(get_confirmed_user)]


async def get_team_member(user: CurrentUser) -> User:
    """Someone on the team, before their second step: only for setting it up and giving a code."""
    if not user.is_staff:
        raise AppError("not_found", "Not found.", 404)
    return user


async def get_staff_user(session: Session, user: CurrentUser) -> User:
    """The Niamind team only. Everyone else gets a plain 404, so the admin pages don't show they exist.
    On the team without a second step in this session: told which it is, so the app can ask for it."""
    await get_team_member(user)
    if not user.acts_as_staff:
        if await two_step.is_on(session, user.id):
            raise AppError("two_step_again", "Please type the 6 digits from your app.", 403)
        raise AppError("two_step_setup", "Set up two-step sign-in first.", 403)
    return user


TeamMember = Annotated[User, Depends(get_team_member)]
StaffUser = Annotated[User, Depends(get_staff_user)]
