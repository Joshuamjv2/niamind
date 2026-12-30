"""Redis blinking for a moment is waited out, not reported."""

import asyncio

from app import redis as ours
from app.config import get_settings


async def test_a_short_blink_goes_unnoticed(monkeypatch) -> None:  # type: ignore[no-untyped-def]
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
