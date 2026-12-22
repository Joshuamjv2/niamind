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


TRUSTED_COOKIE = "niamind_trusted"  # "don't ask here for 30 days"
DEVICE_COOKIE = "niamind_device"  # tells one browser from another
TICKET_COOKIE = "niamind_two_step"  # the password was right, the code comes next


def _sign_in_samesite(name: str) -> SameSite:
    # Apple comes back with a cross-site POST, where a "lax" cookie would not travel (see OAuth above)
    return (
        "none"
        if name in (TRUSTED_COOKIE, DEVICE_COOKIE) and get_settings().cookie_secure
        else "lax"
    )


def set_sign_in_cookie(response: Response, name: str, value: str, *, max_age: int) -> None:
    s = get_settings()
    response.set_cookie(
        name,
        value,
        max_age=max_age,
        path=s.auth_path,
        domain=s.cookie_domain,
        secure=s.cookie_secure,
        httponly=True,
        samesite=_sign_in_samesite(name),
    )


def clear_sign_in_cookie(response: Response, name: str) -> None:
    s = get_settings()
    response.delete_cookie(
        name,
        path=s.auth_path,
        domain=s.cookie_domain,
        secure=s.cookie_secure,
        httponly=True,
        samesite=_sign_in_samesite(name),
    )


def set_device_cookie(response: Response, raw: str) -> None:
    set_sign_in_cookie(response, DEVICE_COOKIE, raw, max_age=400 * 86_400)
