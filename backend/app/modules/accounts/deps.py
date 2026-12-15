from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_session
from app.errors import AppError, forbidden, unauthenticated
from app.modules.accounts.models import User, UserStatus
from app.net import resolve_client_ip
from app.security.tokens import InvalidToken, decode_access_token

_bearer = HTTPBearer(auto_error=False)

Session = Annotated[AsyncSession, Depends(get_session)]


@dataclass(frozen=True)
class ClientInfo:
    ip: str
    user_agent: str | None


def client_info(request: Request) -> ClientInfo:
    s = get_settings()
    ip = resolve_client_ip(
        request.client.host if request.client else None,
        request.headers.get("x-forwarded-for"),
        request.headers.get("cf-connecting-ip"),
        trusted=s.trusted_proxy_cidrs,
        behind_cloudflare=s.behind_cloudflare,
    )
    return ClientInfo(ip=ip, user_agent=request.headers.get("user-agent"))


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
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def get_staff_user(user: CurrentUser) -> User:
    """The Niamind team only. Everyone else gets a plain 404, so the admin pages don't show they exist."""
    if not user.is_staff:
        raise AppError("not_found", "Not found.", 404)
    return user


StaffUser = Annotated[User, Depends(get_staff_user)]
