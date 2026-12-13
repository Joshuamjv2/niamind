"""One shared outgoing HTTP client (connection reuse, sane timeouts). Tests replace it with a fake."""

from functools import lru_cache

import httpx


@lru_cache
def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=httpx.Timeout(8.0, connect=4.0), follow_redirects=False)


async def get_http() -> httpx.AsyncClient:
    return _client()


async def close_http() -> None:
    if _client.cache_info().currsize:
        await _client().aclose()
        _client.cache_clear()
