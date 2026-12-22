"""Keeping private things unreadable to anyone who only has the database, a backup or the file storage.

Each kind of thing has its own key, made from SECRET_KEY. The server can open them (it has to, to show them to
their owner), so this protects against a leaked copy, not against whoever runs the server. Losing SECRET_KEY means
nothing sealed can ever be opened again: keep a copy of it somewhere safe.
"""

import hashlib
import secrets

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.config import get_settings


def _box(purpose: str) -> AESGCM:
    seed = f"niamind {purpose}:{get_settings().secret_key}".encode()
    return AESGCM(hashlib.sha256(seed).digest())


def seal(purpose: str, data: bytes, about: str) -> bytes:
    """`about` ties it to where it belongs, so one person's can't be passed off as another's."""
    nonce = secrets.token_bytes(12)
    return nonce + _box(purpose).encrypt(nonce, data, about.encode())


def unseal(purpose: str, data: bytes, about: str) -> bytes:
    """Raises InvalidTag if SECRET_KEY has changed, or a byte has."""
    return _box(purpose).decrypt(data[:12], data[12:], about.encode())
