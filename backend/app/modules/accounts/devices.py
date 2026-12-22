"""Phones and browsers: which ones someone has signed in on before, and what to call them.

A cookie tells one browser from another; only a hash of it is kept, with when it was last used. It's how a
sign-in from somewhere new gets an email, and the same phone never gets a second one.
"""

import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.mail_look import Box, Button, Small, app_url, write
from app.mailer import Mail
from app.modules.accounts.deps import ClientInfo
from app.modules.accounts.models import KnownDevice, User
from app.security import tokens

KEEP_FOR = timedelta(days=400)
Kind = Literal["phone", "tablet", "computer"]

# the first that matches wins: most browsers also claim to be Chrome and Safari
_BROWSERS = (
    (r"SamsungBrowser/", "Samsung Internet"),
    (r"Edg(e|A|iOS)?/", "Edge"),
    (r"OPR/|OPT/|Opera", "Opera"),
    (r"FxiOS/|Firefox/", "Firefox"),
    (r"CriOS/|Chrome/|Chromium/", "Chrome"),
    (r"Safari/", "Safari"),
)
_SYSTEMS: tuple[tuple[str, str, Kind], ...] = (
    (r"iPhone|iPod", "iPhone", "phone"),
    (r"iPad", "iPad", "tablet"),
    (r"Android.*Mobile", "Android", "phone"),
    (r"Android", "Android tablet", "tablet"),
    (r"CrOS", "Chromebook", "computer"),
    (r"Windows", "Windows", "computer"),
    (r"Macintosh|Mac OS X", "Mac", "computer"),
    (r"Linux", "Linux", "computer"),
)


def describe(user_agent: str | None) -> tuple[str, Kind]:
    """ "Chrome on Windows", and what to draw beside it."""
    ua = user_agent or ""
    browser = next((name for rx, name in _BROWSERS if re.search(rx, ua)), None)
    system = next(((name, kind) for rx, name, kind in _SYSTEMS if re.search(rx, ua)), None)
    if browser and system:
        return f"{browser} on {system[0]}", system[1]
    if system:
        return system[0], system[1]
    return browser or "A device we don't recognise", "computer"


async def remember(db: AsyncSession, user: User, client: ClientInfo) -> tuple[str, bool]:
    """This browser has signed in to this account. Returns its cookie, and whether it's a new one worth an
    email: never someone's very first (signing up, or the first since we began keeping track)."""
    raw = client.device if client.device and len(client.device) <= 100 else None
    now = datetime.now(UTC)
    if raw is None:
        raw, _ = tokens.new_refresh_token()
    hashed = tokens.hash_refresh_token(raw)
    seen = await db.get(KnownDevice, (user.id, hashed)) is not None
    stmt = insert(KnownDevice).values(user_id=user.id, device_hash=hashed, last_at=now)
    await db.execute(
        stmt.on_conflict_do_update(
            index_elements=["user_id", "device_hash"], set_={"last_at": stmt.excluded.last_at}
        )
    )
    watching = user.devices_since is not None
    if not watching:
        user.devices_since = now
    return raw, watching and not seen


async def forget_all(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(delete(KnownDevice).where(KnownDevice.user_id == user_id))


async def sweep(db: AsyncSession) -> int:
    old = KnownDevice.last_at < datetime.now(UTC) - KEEP_FOR
    gone = await db.execute(delete(KnownDevice).where(old))
    await db.commit()
    return int(getattr(gone, "rowcount", 0) or 0)


def new_device_mail(user: User, client: ClientInfo) -> Mail:
    try:
        here = datetime.now(ZoneInfo(user.timezone))
    except (ZoneInfoNotFoundError, ValueError):
        here = datetime.now(UTC)
    return write(
        user.email,
        "New sign-in to your Niamind account",
        "Was this you?",
        Box(describe(client.user_agent)[0], f"{here:%A} {here.day} {here:%B}, {here:%H:%M}"),
        "If it was, nothing more to do.",
        Button("It wasn't me", app_url("/auth/forgot")),
        Small("You'll choose a new password, and everyone is signed out."),
    )
