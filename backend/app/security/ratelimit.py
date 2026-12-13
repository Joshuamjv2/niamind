"""Small Redis rate limiter (fixed windows). Used for login, sign-up and email codes."""

import logging

from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.config import get_settings
from app.errors import rate_limited

log = logging.getLogger(__name__)


async def hit(redis: Redis, key: str, window_seconds: int) -> tuple[int, int]:
    """Count one hit. Returns (count so far in this window, seconds until the window ends)."""
    count = await redis.incr(key)
    ttl = await redis.ttl(key)
    if count == 1 or ttl < 0:
        await redis.expire(key, window_seconds)
        ttl = window_seconds
    return int(count), int(ttl)


async def peek(redis: Redis, key: str) -> tuple[int, int]:
    raw = await redis.get(key)
    if raw is None:
        return 0, 0
    return int(raw), max(int(await redis.ttl(key)), 0)


async def enforce(redis: Redis, key: str, limit: int, window_seconds: int) -> None:
    """Count a hit and raise 429 if the limit is passed. Fails open (with a log) if Redis is down."""
    try:
        count, ttl = await hit(redis, key, window_seconds)
    except RedisError:
        log.exception("rate limiter unavailable")
        if get_settings().rate_limit_fail_open:
            return
        raise rate_limited(window_seconds) from None
    if count > limit:
        raise rate_limited(ttl)


async def ensure_below(redis: Redis, key: str, limit: int) -> None:
    """Raise 429 if the counter at `key` already reached `limit` (does not count a hit)."""
    try:
        count, ttl = await peek(redis, key)
    except RedisError:
        log.exception("rate limiter unavailable")
        if get_settings().rate_limit_fail_open:
            return
        raise rate_limited(60) from None
    if count >= limit:
        raise rate_limited(ttl or 60)


async def count(redis: Redis, key: str) -> int:
    """How many hits so far in this window (0 if Redis is down)."""
    try:
        return (await peek(redis, key))[0]
    except RedisError:
        log.exception("rate limiter unavailable")
        return 0


async def record_failure(redis: Redis, key: str, window_seconds: int) -> None:
    try:
        await hit(redis, key, window_seconds)
    except RedisError:
        log.exception("rate limiter unavailable")


async def clear(redis: Redis, key: str) -> None:
    try:
        await redis.delete(key)
    except RedisError:
        log.exception("rate limiter unavailable")
