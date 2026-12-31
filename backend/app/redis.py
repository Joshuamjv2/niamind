import asyncio
import time
from collections.abc import AsyncIterator
from functools import lru_cache
from typing import Annotated, Any

from fastapi import Depends
from redis.asyncio import Redis
from redis.exceptions import ConnectionError, TimeoutError

from app.config import get_settings

WAITS = (0.1, 0.2, 0.4, 0.8, 1.0)  # between tries: a restart passes in a second or two
LEFT_ALONE = 3.0  # once it's really down, seconds before anyone asks it again


class Patient(Redis):
    """Waits out a short blink. But every request asks Redis something, so once it is really down nobody waits
    any more: they hear "down" at once, and every few seconds one request looks whether it's back."""

    _down = False
    _ask_again = 0.0

    async def execute_command(self, *args: Any, **options: Any) -> Any:
        now = time.monotonic()
        if self._down:
            if now < self._ask_again:
                raise ConnectionError("Redis was down a moment ago")
            self._ask_again = now + LEFT_ALONE  # this one looks; the others needn't
        for wait in (*(() if self._down else WAITS), None):
            try:
                answer = await super().execute_command(*args, **options)  # type: ignore[no-untyped-call]
            except (ConnectionError, TimeoutError):
                if wait is None or self._down:
                    self._down, self._ask_again = True, time.monotonic() + LEFT_ALONE
                    raise
                await asyncio.sleep(wait)
            else:
                self._down = False
                return answer
        raise AssertionError("unreachable")


@lru_cache
def _client() -> Redis:
    return Patient.from_url(
        get_settings().redis_url,
        decode_responses=True,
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
