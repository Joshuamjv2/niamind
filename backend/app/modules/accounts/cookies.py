"""The cookies this API sets. Each is httpOnly and limited to the paths that need it."""

from typing import Literal

from fastapi import Response

from app.config import get_settings

SameSite = Literal["lax", "strict", "none"]

OAUTH_STATE_COOKIE = "niamind_oauth_state"
OAUTH_PENDING_COOKIE = "niamind_oauth_pending"
OAUTH_PATH = "/v1/auth/oauth"


def set_refresh_cookie(response: Response, raw_token: str) -> None:
    s = get_settings()
    response.set_cookie(
        s.refresh_cookie_name,
        raw_token,
        max_age=s.refresh_token_days * 86400,
        path=s.auth_path,
        domain=s.cookie_domain,
        secure=s.cookie_secure,
        httponly=True,
        samesite=s.cookie_samesite,
    )


def clear_refresh_cookie(response: Response) -> None:
    s = get_settings()
    response.delete_cookie(
        s.refresh_cookie_name,
        path=s.auth_path,
        domain=s.cookie_domain,
        secure=s.cookie_secure,
        httponly=True,
        samesite=s.cookie_samesite,
    )


def set_oauth_cookie(
    response: Response, name: str, value: str, *, max_age: int, samesite: SameSite = "lax"
) -> None:
    s = get_settings()
    response.set_cookie(
        name,
        value,
        max_age=max_age,
        path=OAUTH_PATH,
        domain=s.cookie_domain,
        secure=s.cookie_secure or samesite == "none",
        httponly=True,
        samesite=samesite,
    )


def clear_oauth_cookie(response: Response, name: str, *, samesite: SameSite = "lax") -> None:
    s = get_settings()
    response.delete_cookie(
        name,
        path=OAUTH_PATH,
        domain=s.cookie_domain,
        secure=s.cookie_secure or samesite == "none",
        httponly=True,
        samesite=samesite,
    )
