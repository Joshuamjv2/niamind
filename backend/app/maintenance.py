"""Housekeeping the worker runs every few minutes. Safe to run twice at once."""

import asyncio
import contextlib
import logging
import signal
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app import backup
from app.config import get_settings
from app.db import SessionLocal, engine
from app.http import close_http, get_http
from app.mailer import get_mailer
from app.modules.accounts import devices, two_step
from app.modules.accounts.models import AuthChallenge, RefreshToken
from app.modules.circle import links as letter_links
from app.modules.media import service as media
from app.modules.posts import files as post_files
from app.modules.posts import service as posts
from app.modules.problems import catch
from app.modules.problems import service as problems
from app.modules.push import service as push
from app.modules.rooms import service as rooms
from app.modules.safety import copies
from app.modules.safety import service as safety
from app.modules.safety.leaving import sweep_left
from app.modules.safety.removal import sweep_unconfirmed
from app.modules.spaces import asking
from app.modules.teamlog import service as teamlog
from app.modules.updates import service as updates
from app.modules.voice import service as voice

log = logging.getLogger("niamind.worker")


async def cleanup_expired(db: AsyncSession) -> dict[str, int]:
    """Old sessions and emailed codes are useless; keep a few days only to explain odd reports."""
    now = datetime.now(UTC)
    tokens = await db.execute(
        delete(RefreshToken).where(RefreshToken.expires_at < now - timedelta(days=7))
    )
    codes = await db.execute(
        delete(AuthChallenge).where(AuthChallenge.expires_at < now - timedelta(days=1))
    )
    await db.commit()
    return {"refresh_tokens": tokens.rowcount or 0, "codes": codes.rowcount or 0}  # type: ignore[attr-defined]


async def run_once() -> dict[str, Any]:
    result: dict[str, Any] = {}
    async with SessionLocal() as db:
        result["cleanup"] = await cleanup_expired(db)
    async with SessionLocal() as db:
        result["media"] = await media.sweep(db)
    async with SessionLocal() as db:
        result["rooms"] = await rooms.sweep(db)
        result["voice"] = await voice.sweep(db)
    async with SessionLocal() as db:
        result["taken_down"] = await safety.sweep_removed(db)
        result["report_copies"] = await copies.sweep(db)
        result["unconfirmed"] = await sweep_unconfirmed(db)
        result["left"] = await sweep_left(db)
        result["files_moved"] = await post_files.sweep(db)
    async with SessionLocal() as db:
        result["updates"] = await updates.sweep(db)
        result["space_asks"] = await asking.sweep(db)
        result["trusted_devices"] = await two_step.sweep(db)
        result["known_devices"] = await devices.sweep(db)
        result["letter_links"] = await letter_links.sweep(db)
        result["sends"] = await posts.sweep_sends(db)
        result["problems"] = await problems.sweep(db)
        result["team_log"] = await teamlog.sweep(db)
    if backup.enabled():
        try:  # once a day; a failed backup is logged and tried again next round
            result["backup"] = await asyncio.to_thread(backup.run)
        except Exception:
            log.exception("database backup failed; trying again next round")
            result["backup"] = "failed"
    return result


async def send_notifications(stop: asyncio.Event) -> None:
    """Reminders and phone notifications can't wait for the housekeeping round, so they get their own."""
    s = get_settings()
    if not s.vapid_private_key:
        log.info("phone notifications are off: VAPID_PRIVATE_KEY is not set")
    while not stop.is_set():
        try:
            async with SessionLocal() as db:
                await rooms.remind(db)  # under the bell too, so with or without phones
                await push.send_due(db, await get_http())
        except Exception:
            log.exception("sending notifications failed; trying again next round")
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), timeout=s.push_interval_seconds)


async def tell_team_of_problems(stop: asyncio.Event) -> None:
    """Every minute: write down what broke here, and email the team if there's something to say."""
    while not stop.is_set():
        wait = 60
        await problems.flush()
        try:
            async with SessionLocal() as db:
                if await problems.tell_team(db, get_mailer()) is False:
                    wait = 600  # no email would go: don't knock every minute
        except Exception:
            log.exception("telling the team what broke failed; trying again")
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), timeout=wait)
    await problems.flush()


async def run_forever() -> None:
    catch.listen()
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stop.set)
    interval = get_settings().worker_interval_seconds
    log.info("worker started, every %s seconds", interval)
    sender = asyncio.create_task(send_notifications(stop))
    teller = asyncio.create_task(tell_team_of_problems(stop))
    while not stop.is_set():
        try:
            log.info("housekeeping: %s", await run_once())
        except Exception:
            log.exception("housekeeping failed; trying again next round")
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), timeout=interval)
    await sender
    await teller
    await close_http()
    await engine.dispose()
    log.info("worker stopped")
