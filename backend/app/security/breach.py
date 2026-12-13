"""Has this password appeared in a known data leak? Uses the Have I Been Pwned range API.

Only the first 5 characters of the password's SHA-1 are sent, never the password (k-anonymity).
If the service is slow or down we say "no": signing up must not depend on someone else's uptime.
"""

import hashlib
import logging

import httpx

from app.http import get_http

log = logging.getLogger(__name__)


async def is_breached(password: str) -> bool:
    digest = hashlib.sha1(password.encode(), usedforsecurity=False).hexdigest().upper()  # noqa: S324
    prefix, suffix = digest[:5], digest[5:]
    try:
        r = await (await get_http()).get(
            f"https://api.pwnedpasswords.com/range/{prefix}",
            headers={"Add-Padding": "true", "User-Agent": "niamind-api"},
            timeout=3,
        )
        r.raise_for_status()
    except httpx.HTTPError:
        log.warning("breached-password check unavailable")
        return False
    for line in r.text.splitlines():
        found, _, count = line.partition(":")
        if found.strip() == suffix and count.strip().isdigit() and int(count) > 0:
            return True  # padded fake lines have a count of 0
    return False
