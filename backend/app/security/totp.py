"""The 6 digits an authenticator app shows (RFC 6238), and how their secrets and backup codes are kept.

A secret is stored locked with a key made from SECRET_KEY, so a copy of the database alone can't make codes.
Changing SECRET_KEY means everyone sets their app up again.
"""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote, urlencode

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.config import get_settings

STEP_SECONDS = 30
DIGITS = 6
# no 0/o, 1/l/i, u/v: easy to read off paper
_LETTERS = "abcdefghjkmnpqrstwxyz23456789"


def new_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode()


def code_at(secret: str, step: int) -> str:
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    number = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(number % 10**DIGITS).zfill(DIGITS)


def matching_step(
    secret: str, code: str, *, after: int = 0, now: float | None = None
) -> int | None:
    """Which 30 seconds this code belongs to: now, or one either side for a phone's clock that's a little off.
    Only later than `after`, so a code someone watched you type can't be used again."""
    here = int((time.time() if now is None else now) // STEP_SECONDS)
    for step in (here, here - 1, here + 1):
        if step > after and hmac.compare_digest(code_at(secret, step), code):
            return step
    return None


def setup_uri(secret: str, account: str) -> str:
    """What the square code says, and what "Open my app" opens."""
    query = urlencode({"secret": secret, "issuer": "Niamind"})
    return f"otpauth://totp/{quote(f'Niamind:{account}')}?{query}"


def _box() -> AESGCM:
    return AESGCM(
        hashlib.sha256(b"niamind two-step:" + get_settings().secret_key.encode()).digest()
    )


def lock(secret: str, owner: str) -> str:
    nonce = secrets.token_bytes(12)
    return base64.b64encode(nonce + _box().encrypt(nonce, secret.encode(), owner.encode())).decode()


def unlock(locked: str, owner: str) -> str | None:
    """None if SECRET_KEY changed since: no code will match, and the app has to be set up again."""
    raw = base64.b64decode(locked)
    try:
        return _box().decrypt(raw[:12], raw[12:], owner.encode()).decode()
    except InvalidTag:
        return None


def new_backup_codes(n: int = 10) -> list[str]:
    def part() -> str:
        return "".join(secrets.choice(_LETTERS) for _ in range(4))

    return [f"{part()}-{part()}" for _ in range(n)]


def hash_backup_code(owner: str, code: str) -> str:
    key = get_settings().secret_key.encode()
    return hmac.new(key, f"backup:{owner}:{code}".encode(), hashlib.sha256).hexdigest()
