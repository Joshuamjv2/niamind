from collections.abc import AsyncIterator
from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from redis.asyncio import Redis
from redis.asyncio.retry import Retry
from redis.backoff import ExponentialBackoff

from app.config import get_settings


@lru_cache
def _client() -> Redis:
    # a restart or a busy moment on the server passes in a second or two: wait it out before calling it down
    return Redis.from_url(
        get_settings().redis_url,
        decode_responses=True,
        retry=Retry(ExponentialBackoff(cap=1, base=0.1), 5),
        socket_connect_timeout=2,
        socket_timeout=3,
    )


async def get_redis() -> AsyncIterator[Redis]:
    yield _client()


Cache = Annotated[Redis, Depends(get_redis)]


async def close_redis() -> None:
    if _client.cache_info().currsize:
        await _client().aclose()
        _client.cache_clear()
