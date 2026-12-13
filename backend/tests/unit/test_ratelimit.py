import fakeredis
import pytest
from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.config import get_settings
from app.errors import AppError
from app.security import ratelimit


@pytest.fixture
def r() -> fakeredis.FakeAsyncRedis:
    return fakeredis.FakeAsyncRedis(decode_responses=True)


async def test_enforce_allows_up_to_limit_then_429(r: fakeredis.FakeAsyncRedis) -> None:
    for _ in range(3):
        await ratelimit.enforce(r, "k", 3, 60)
    with pytest.raises(AppError) as exc:
        await ratelimit.enforce(r, "k", 3, 60)
    assert exc.value.status_code == 429
    assert exc.value.code == "rate_limited"
    assert 0 < exc.value.details["retry_after"] <= 60
    assert exc.value.headers is not None
    assert "Retry-After" in exc.value.headers


async def test_window_expires(r: fakeredis.FakeAsyncRedis) -> None:
    await ratelimit.enforce(r, "k", 1, 60)
    await r.delete("k")  # what the end of the window looks like
    await ratelimit.enforce(r, "k", 1, 60)


async def test_failure_counter_blocks_then_clears(r: fakeredis.FakeAsyncRedis) -> None:
    for _ in range(2):
        await ratelimit.record_failure(r, "f", 60)
    with pytest.raises(AppError):
        await ratelimit.ensure_below(r, "f", 2)
    await ratelimit.clear(r, "f")
    await ratelimit.ensure_below(r, "f", 2)


async def test_key_without_ttl_gets_one(r: fakeredis.FakeAsyncRedis) -> None:
    await r.set("stuck", 5)  # simulates a crash between INCR and EXPIRE
    await ratelimit.hit(r, "stuck", 30)
    assert 0 < await r.ttl("stuck") <= 30


class _BrokenRedis:
    async def incr(self, *_: object) -> int:
        raise RedisError("down")

    async def get(self, *_: object) -> None:
        raise RedisError("down")

    async def delete(self, *_: object) -> None:
        raise RedisError("down")


async def test_redis_down_fails_open_by_default() -> None:
    broken: Redis = _BrokenRedis()  # type: ignore[assignment]
    await ratelimit.enforce(broken, "k", 1, 60)
    await ratelimit.ensure_below(broken, "k", 1)
    await ratelimit.record_failure(broken, "k", 60)
    await ratelimit.clear(broken, "k")


async def test_redis_down_can_fail_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "rate_limit_fail_open", False)
    broken: Redis = _BrokenRedis()  # type: ignore[assignment]
    with pytest.raises(AppError):
        await ratelimit.enforce(broken, "k", 1, 60)
    with pytest.raises(AppError):
        await ratelimit.ensure_below(broken, "k", 1)
