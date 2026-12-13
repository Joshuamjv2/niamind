from collections.abc import AsyncIterator
from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from redis.asyncio import Redis

from app.config import get_settings


@lru_cache
def _client() -> Redis:
    return Redis.from_url(get_settings().redis_url, decode_responses=True)


async def get_redis() -> AsyncIterator[Redis]:
    yield _client()


Cache = Annotated[Redis, Depends(get_redis)]


async def close_redis() -> None:
    if _client.cache_info().currsize:
        await _client().aclose()
        _client.cache_clear()
