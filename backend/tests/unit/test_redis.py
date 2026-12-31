"""Redis blinking for a moment is waited out, not reported."""

import asyncio
import time

import pytest
from redis.exceptions import ConnectionError

from app import redis as ours
from app.config import get_settings


async def test_a_short_blink_goes_unnoticed(monkeypatch: pytest.MonkeyPatch) -> None:
    async def answer(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        while line := await reader.readline():
            if line.strip().upper() == b"PING":
                writer.write(b"+PONG\r\n")
            elif line.strip().upper() in (b"HELLO", b"CLIENT"):
                writer.write(b"-ERR unknown command\r\n")
        writer.close()

    first = await asyncio.start_server(answer, "127.0.0.1", 0)
    port = first.sockets[0].getsockname()[1]
    first.close()
    await first.wait_closed()  # nobody is listening now: Redis is restarting

    monkeypatch.setattr(get_settings(), "redis_url", f"redis://127.0.0.1:{port}/0?protocol=2")
    ours._client.cache_clear()
    client = ours._client()
    try:
        asking = asyncio.ensure_future(client.ping())
        await asyncio.sleep(0.5)
        assert not asking.done()
        back = await asyncio.start_server(answer, "127.0.0.1", port)
        assert await asyncio.wait_for(asking, 10)
        await client.aclose()
        back.close()
    finally:
        ours._client.cache_clear()


async def test_really_down_nobody_waits_and_it_is_noticed_when_back(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(ours, "WAITS", (0.01,))
    monkeypatch.setattr(ours, "LEFT_ALONE", 0.2)
    client = ours.Patient(host="127.0.0.1", port=1)
    tried = 0

    async def nobody(*_: object, **__: object) -> None:
        nonlocal tried
        tried += 1
        raise ConnectionError("refused")

    async def back(*_: object, **__: object) -> str:
        return "PONG"

    monkeypatch.setattr("redis.asyncio.Redis.execute_command", nobody)
    for _ in range(20):
        with pytest.raises(ConnectionError):
            await client.execute_command("PING")
    assert tried == 2  # the first asked twice; nobody after it asked at all
    await asyncio.sleep(0.25)
    monkeypatch.setattr("redis.asyncio.Redis.execute_command", back)
    began = time.monotonic()
    assert await client.execute_command("PING") == "PONG"
    assert await client.execute_command("PING") == "PONG"
    assert time.monotonic() - began < 0.1
