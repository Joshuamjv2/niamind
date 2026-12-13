"""Cloudflare Turnstile: a quiet "are you a person" check. Off until TURNSTILE_SECRET_KEY is set."""

import logging

import httpx

from app.config import get_settings
from app.errors import AppError
from app.http import get_http

log = logging.getLogger(__name__)
VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"


def enabled() -> bool:
    return bool(get_settings().turnstile_secret_key)


async def require(token: str | None, ip: str) -> None:
    secret = get_settings().turnstile_secret_key
    if not secret:
        return
    if not token:
        raise AppError("bot_check_required", "Please complete the quick check.", 400)
    try:
        r = await (await get_http()).post(
            VERIFY_URL, data={"secret": secret, "response": token, "remoteip": ip}, timeout=5
        )
        ok = r.json().get("success") is True
    except (httpx.HTTPError, ValueError):
        # Cloudflare unreachable: let real people through rather than lock everyone out
        log.exception("turnstile check could not run")
        return
    if not ok:
        raise AppError("bot_check_failed", "That check did not pass. Please try again.", 400)
