"""The live connection: who may open one, and that the right nudges reach the right people."""

import asyncio
import contextlib
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from app import live
from app.config import get_settings
from app.db import SessionLocal
from app.modules.accounts.models import User
from tests.api.test_rooms import open_room, person
from tests.helpers import signup

pytestmark = pytest.mark.usefixtures("seeded")


class FakeSocket:
    """Plays the browser's side of a WebSocket."""

    def __init__(self) -> None:
        self.incoming: asyncio.Queue[Any] = asyncio.Queue()
        self.sent: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self.closed: int | None = None

    async def receive_json(self) -> Any:
        msg = await self.incoming.get()
        if msg is None:
            raise ConnectionError("the browser went away")
        return msg

    async def send_json(self, data: Any) -> None:
        self.sent.put_nowait(data)

    async def close(self, code: int = 1000, reason: str | None = None) -> None:
        self.closed = code

    async def next(self, **match: Any) -> dict[str, Any]:
        """The next message like `match` (others, such as pings, are skipped)."""
        while True:
            m = await asyncio.wait_for(self.sent.get(), 3)
            if all(m.get(k) == v for k, v in match.items()):
                return m

    async def nothing_like(self, **match: Any) -> None:
        with contextlib.suppress(TimeoutError):
            await self.next(**match)
            raise AssertionError(f"did not expect {match}")


@contextlib.asynccontextmanager
async def connected(token: str | None):  # type: ignore[no-untyped-def]
    ws = FakeSocket()
    task = asyncio.create_task(live.serve(ws))
    if token is not None:
        ws.incoming.put_nowait({"t": "auth", "token": token})
        await ws.next(t="ready")
    try:
        yield ws
    finally:
        ws.incoming.put_nowait(None)
        with contextlib.suppress(BaseException):
            await asyncio.wait_for(task, 3)


async def account(client: httpx.AsyncClient, n: int, *spaces: str) -> tuple[str, dict[str, str]]:
    data = await signup(client, n)
    h = {"Authorization": f"Bearer {data['access_token']}"}
    for s in spaces:
        assert (await client.post(f"/v1/spaces/{s}/join", headers=h)).status_code == 200
    return data["access_token"], h


async def test_it_needs_a_valid_sign_in_first(client: httpx.AsyncClient) -> None:
    ws = FakeSocket()
    ws.incoming.put_nowait({"t": "auth", "token": "not-a-token"})
    await live.serve(ws)
    assert ws.closed == 4401
    ws = FakeSocket()
    ws.incoming.put_nowait({"t": "hello"})
    await live.serve(ws)
    assert ws.closed == 4401


def test_only_the_apps_own_pages_may_connect() -> None:
    allowed = get_settings().cors_origins[0]
    assert live.origin_allowed(allowed)
    assert not live.origin_allowed("https://evil.example")


async def test_a_new_post_reaches_everyone_and_a_room_only_its_people(
    client: httpx.AsyncClient,
) -> None:
    token_a, a = await account(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    async with connected(token_a) as ws:
        r = await client.post(
            "/v1/posts",
            headers=b,
            json={"space_id": "night-owls", "kind": "words", "text": "Still up."},
        )
        assert r.status_code == 201
        assert (await ws.next(t="feed"))["space"] == "night-owls"

        # a room A is not in: A hears the list changed, never what is said inside
        rid = await open_room(client, b)
        await ws.next(t="rooms")
        await client.post("/v1/me/room/messages", headers=b, json={"text": "hello"})
        await ws.nothing_like(t="room", id=rid)

        # once A joins, the socket follows A into the room
        assert (await client.post(f"/v1/rooms/{rid}/join", headers=a)).status_code == 204
        await ws.next(t="me", what="room")
        await client.post("/v1/me/room/speak", headers=b)
        await client.post("/v1/me/room/messages", headers=b, json={"text": "welcome"})
        await ws.next(t="room", id=rid)


async def test_your_circle_and_your_posts_tell_you(client: httpx.AsyncClient) -> None:
    token_a, a = await account(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    me = (await client.get("/v1/me", headers=a)).json()["id"]
    async with connected(token_a) as ws:
        await client.post("/v1/circle/requests", headers=b, json={"to": me})
        await ws.next(t="me", what="circle")
        post = (
            await client.post(
                "/v1/posts",
                headers=a,
                json={"space_id": "night-owls", "kind": "words", "text": "Mine."},
            )
        ).json()["id"]
        await client.put(f"/v1/posts/{post}/heart", headers=b)
        await ws.next(t="me", what="posts")


async def test_signing_out_everywhere_ends_the_connection(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live, "PING_SECONDS", 0.2)
    token, _ = await account(client, 1)
    async with connected(token) as ws:
        await ws.next(t="ping")
        async with SessionLocal() as db:
            await db.execute(update(User).values(token_version=User.token_version + 1))
            await db.commit()
        for _ in range(20):
            if ws.closed:
                break
            await asyncio.sleep(0.1)
        assert ws.closed == 4401


async def test_one_person_cant_open_connections_without_end(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "live_connections_per_person", 2)
    token, _ = await account(client, 1)
    other, _ = await account(client, 2)
    async with connected(token), connected(token):
        ws = FakeSocket()
        ws.incoming.put_nowait({"t": "auth", "token": token})
        await asyncio.wait_for(live.serve(ws), 3)
        assert ws.closed == 4429
        async with connected(other):  # nobody else is held up
            pass
    async with connected(token):  # closing one makes room again
        pass
