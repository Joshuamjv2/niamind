"""Talking to the browsers' own notification services (Google, Mozilla, Apple, Microsoft).

Each message is locked for one browser (RFC 8291), so the service passing it on can't read it, and signed with
our key (RFC 8292), so nobody else can send to our people.
"""

import base64
import os
import time
from functools import lru_cache
from urllib.parse import urlsplit

import httpx
import jwt
from cryptography.hazmat.primitives import hashes, hmac
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from app.config import get_settings

# We send to addresses that browsers hand us, so only to the services browsers really use: otherwise anyone
# could point this server at any address they like.
SERVICES = (
    "fcm.googleapis.com",
    ".push.services.mozilla.com",
    ".push.apple.com",
    ".notify.windows.com",
)


def b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def known_service(endpoint: str) -> bool:
    try:
        u = urlsplit(endpoint)
        host, port = u.hostname or "", u.port
    except ValueError:
        return False
    return (
        u.scheme == "https"
        and port in (None, 443)
        and u.username is None
        and any(host == s or (s.startswith(".") and host.endswith(s)) for s in SERVICES)
    )


def _point(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)


def new_private_key() -> str:
    n = ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value
    return b64(n.to_bytes(32, "big"))


def _private(raw: str) -> ec.EllipticCurvePrivateKey:
    return ec.derive_private_key(int.from_bytes(unb64(raw), "big"), ec.SECP256R1())


@lru_cache
def _ours(raw: str) -> tuple[ec.EllipticCurvePrivateKey, str]:
    key = _private(raw)
    return key, b64(_point(key.public_key()))


def public_key() -> str | None:
    """What the app needs to ask for notifications. None: they're not set up on this server."""
    raw = get_settings().vapid_private_key
    return _ours(raw)[1] if raw else None


def _mac(key: bytes, data: bytes) -> bytes:
    h = hmac.HMAC(key, hashes.SHA256())
    h.update(data)
    return h.finalize()


def lock(
    message: bytes,
    p256dh: str,
    auth: str,
    *,
    salt: bytes | None = None,
    once: ec.EllipticCurvePrivateKey | None = None,
) -> bytes:
    """Lock a message for one browser. `salt` and `once` are fresh every time, except in the standard's example."""
    salt = salt or os.urandom(16)
    once = once or ec.generate_private_key(ec.SECP256R1())
    theirs = unb64(p256dh)
    shared = once.exchange(
        ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), theirs)
    )
    mine = _point(once.public_key())
    start = _mac(_mac(unb64(auth), shared), b"WebPush: info\x00" + theirs + mine + b"\x01")
    prk = _mac(salt, start)
    key = _mac(prk, b"Content-Encoding: aes128gcm\x00\x01")[:16]
    nonce = _mac(prk, b"Content-Encoding: nonce\x00\x01")[:12]
    head = salt + (4096).to_bytes(4, "big") + bytes([len(mine)]) + mine
    return head + AESGCM(key).encrypt(nonce, message + b"\x02", None)


async def send(
    http: httpx.AsyncClient, endpoint: str, p256dh: str, auth: str, message: bytes, ttl: int
) -> int:
    """Hand it over; returns the service's answer. 404 or 410 means that browser is gone for good."""
    s = get_settings()
    assert s.vapid_private_key
    key, public = _ours(s.vapid_private_key)
    u = urlsplit(endpoint)
    token = jwt.encode(
        {
            "aud": f"{u.scheme}://{u.netloc}",
            "exp": int(time.time()) + 12 * 3600,
            "sub": "mailto:info@niamind.com",
        },
        key,
        algorithm="ES256",
    )
    r = await http.post(
        endpoint,
        content=lock(message, p256dh, auth),
        headers={
            "Authorization": f"vapid t={token}, k={public}",
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "TTL": str(ttl),
            "Urgency": "normal",
        },
    )
    return r.status_code
