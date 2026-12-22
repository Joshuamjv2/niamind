"""Password hashing (argon2id) and the password policy. Hashing is CPU-heavy, so it runs in a thread."""

import asyncio
import re
import unicodedata
from functools import lru_cache

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.config import get_settings

# A short list of passwords nobody should use. Swap for a larger list (e.g. the top 100k) before launch.
COMMON_PASSWORDS = frozenset(
    [
        "password",
        "password1",
        "password12",
        "password123",
        "password1234",
        "passw0rd",
        "p@ssw0rd",
        "p@ssword",
        "1234567890",
        "12345678910",
        "123456789012",
        "0123456789",
        "1q2w3e4r5t",
        "1qaz2wsx3edc",
        "qwertyuiop",
        "qwerty123",
        "qwerty1234",
        "qwertyuiop123",
        "asdfghjkl",
        "zxcvbnm123",
        "abcdefghij",
        "abc1234567",
        "iloveyou123",
        "iloveyou1234",
        "letmein123",
        "letmein1234",
        "welcome123",
        "welcome1234",
        "admin12345",
        "administrator",
        "changeme123",
        "changeme1234",
        "monkey1234",
        "dragon1234",
        "football123",
        "baseball123",
        "superman123",
        "trustno1234",
        "sunshine123",
        "princess123",
        "whatever123",
        "niamind123",
        "niamind1234",
    ]
)

RESERVED_HANDLES = frozenset(
    [
        "admin",
        "administrator",
        "root",
        "system",
        "support",
        "help",
        "staff",
        "mod",
        "moderator",
        "niamind",
        "porch",
        "team",
        "official",
        "security",
        "abuse",
        "postmaster",
        "noreply",
        "me",
        "you",
        "null",
        "undefined",
        "api",
        "www",
    ]
)


# letters from other alphabets that look just like ours: Cyrillic, Greek, and a few others
_TWINS = str.maketrans("іıɩιаαмηոḍԁ|!10@", "iiiiaamnnddiiioa")


def _plain(text: str) -> str:
    """How a word reads at a glance: accents off, look-alikes swapped, l and I and 1 all the same."""
    t = unicodedata.normalize("NFKD", text).casefold().translate(_TWINS)
    t = "".join(c for c in t if c.isalnum())
    return t.replace("l", "i").replace("rn", "m")


def sounds_like_us(text: str) -> bool:
    """Does a name or handle read as Niamind? Inside one word (niamindhq, N1amind), or spelled out across a few
    (Nia Mind, N i a m i n d). Real names that only run together, like Tania Mindaye, are left alone."""
    words = [w for w in (_plain(x) for x in re.split(r"[\s_.\-]+", text)) if w]
    if any("niamind" in w for w in words):
        return True
    for i in range(len(words)):
        run = ""
        for w in words[i:]:
            run += w
            if run == "niamind":
                return True
            if len(run) > 7:
                break
    return False


def is_ours(handle: str) -> bool:
    """Handles only Niamind's own accounts may have, so nobody can pretend to speak for Niamind."""
    return sounds_like_us(handle)


def is_kept(handle: str) -> bool:
    return handle in RESERVED_HANDLES or is_ours(handle)


HANDLE_RE = re.compile(r"^[a-z0-9_]{3,20}$")


@lru_cache
def _hasher() -> PasswordHasher:
    s = get_settings()
    return PasswordHasher(
        memory_cost=s.argon2_memory_kib,
        time_cost=s.argon2_time_cost,
        parallelism=s.argon2_parallelism,
    )


def hash_password_sync(password: str) -> str:
    return _hasher().hash(password)


def verify_password_sync(password_hash: str, password: str) -> bool:
    try:
        return _hasher().verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    return _hasher().check_needs_rehash(password_hash)


_gate: asyncio.Semaphore | None = None


def _hash_gate() -> asyncio.Semaphore:
    """Each hash needs argon2_memory_kib of RAM: only a few may run at the same moment."""
    global _gate
    if _gate is None:
        _gate = asyncio.Semaphore(max(1, get_settings().argon2_concurrency))
    return _gate


async def hash_password(password: str) -> str:
    async with _hash_gate():
        return await asyncio.to_thread(hash_password_sync, password)


async def verify_password(password_hash: str, password: str) -> bool:
    async with _hash_gate():
        return await asyncio.to_thread(verify_password_sync, password_hash, password)


@lru_cache
def _dummy_hash() -> str:
    return hash_password_sync("not-a-real-password")


async def burn_verify(password: str) -> None:
    """Spend the same time as a real check, so unknown emails cannot be told apart by timing."""
    await verify_password(_dummy_hash(), password)


def password_problem(password: str, *, email: str = "", handle: str = "") -> str | None:
    """Return a gentle message if the password is not acceptable, else None."""
    min_len = get_settings().password_min_length
    if len(password) < min_len:
        return f"Use at least {min_len} characters."
    if len(password) > 128:
        return "That is longer than we can keep. Use at most 128 characters."
    lowered = password.lower()
    if lowered in COMMON_PASSWORDS or len(set(lowered)) <= 2:
        return "That password is too easy to guess. Try a few words together."
    local = email.split("@")[0].lower()
    if (len(local) >= 4 and local in lowered) or (len(handle) >= 4 and handle.lower() in lowered):
        return "Please do not use your email or handle in your password."
    return None
