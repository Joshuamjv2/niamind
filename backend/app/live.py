"""Live updates: one WebSocket per open app, so screens change the moment something happens.

The socket carries nudges, never content: "room X changed", "your circle changed", "a post went up in
space Y". The app then fetches what it needs through the normal API, with all its checks. So nothing
private travels here, and a dropped socket only means the app falls back to asking every few seconds.

Across API processes, nudges go through Redis (pub/sub): any process can publish, and every process
passes them on to the sockets it holds. Channels:
  user:<id>   just for that person (their circle, their posts, which room they are in)
  room:<id>   people in that room (a message, someone came or went, a pin, closing)
  rooms       everyone (a room opened, closed, or its head count changed; it says in which spaces, and the app
              ignores rooms it doesn't list)
  feed        everyone (a new post, with its space; the app ignores spaces it isn't in)
  post:<id>   people looking at that post's comments

The socket also tells us someone is still here: while it is open, their room keeps them in.
"""

import asyncio
import contextlib
import json
import logging
import uuid
from collections import Counter
from collections.abc import Awaitable, Callable
from typing import Any, Protocol

from redis.asyncio import Redis

from app.config import get_settings

log = logging.getLogger("niamind.live")

PREFIX = "live:"
PING_SECONDS = 25
AUTH_SECONDS = 10
NUDGE_SECONDS = 1


def _default_redis() -> Redis:
    from app.redis import _client

    return _client()


_redis_for: Callable[[], Any] = _default_redis


def use_redis(factory: Callable[[], Any]) -> None:
    """Tests swap in a fake Redis."""
    global _redis_for
    _redis_for = factory


# --- publishing -------------------------------------------------------------------------------------


async def nudge(channel: str, **event: Any) -> None:
    """Tell everyone listening on a channel that something changed. Never fails the request: if Redis
    is down, the apps still find out at their next poll."""
    try:
        async with asyncio.timeout(NUDGE_SECONDS):  # nobody's request waits long for a nudge
            await _redis_for().publish(
                PREFIX + channel, json.dumps({"c": channel, **event}, default=str)
            )
    except Exception:  # noqa: BLE001 - a missed nudge is harmless
        log.warning("live: could not publish to %s", channel, exc_info=True)


async def room_changed(
    *room_ids: uuid.UUID | None, list_too: bool = True, spaces: list[str] | None = None
) -> None:
    """`spaces`: whose lists of rooms this changes (slugs; "open" is the porch), so everybody else's app
    doesn't ask for nothing. None: we don't know, so everyone looks."""
    ids = {str(r) for r in room_ids if r}
    for rid in ids:
        await nudge(f"room:{rid}", t="room", id=rid)
    if list_too:
        await nudge("rooms", t="rooms", ids=sorted(ids), spaces=spaces)


async def user_changed(user_id: uuid.UUID, what: str) -> None:
    await nudge(f"user:{user_id}", t="me", what=what)


# --- the hub: one Redis subscription per process, shared by all its sockets -------------------------


class Hub:
    def __init__(self) -> None:
        self._subs: dict[str, set[asyncio.Queue[dict[str, Any]]]] = {}
        self._task: asyncio.Task[None] | None = None

    def listen(self, q: asyncio.Queue[dict[str, Any]], channels: set[str]) -> None:
        for c in channels:
            self._subs.setdefault(c, set()).add(q)
        self._ensure_running()

    def stop_listening(self, q: asyncio.Queue[dict[str, Any]], channels: set[str]) -> None:
        for c in channels:
            group = self._subs.get(c)
            if group is not None:
                group.discard(q)
                if not group:
                    del self._subs[c]

    def deliver(self, channel: str, event: dict[str, Any]) -> None:
        for q in list(self._subs.get(channel, ())):
            with contextlib.suppress(
                asyncio.QueueFull
            ):  # a stuck socket misses nudges, others don't wait
                q.put_nowait(event)

    def _ensure_running(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.get_running_loop().create_task(self._run())

    async def _run(self) -> None:
        while True:
            try:
                pubsub = _redis_for().pubsub()
                await pubsub.psubscribe(PREFIX + "*")
                async for msg in pubsub.listen():
                    if msg.get("type") != "pmessage":
                        continue
                    try:
                        event = json.loads(msg["data"])
                    except (TypeError, ValueError):
                        continue
                    self.deliver(str(event.get("c", "")), event)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 - Redis went away: try again shortly
                log.warning("live: lost the Redis subscription, retrying", exc_info=True)
                await asyncio.sleep(2)

    async def close(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._task
            self._task = None


hub = Hub()


# --- one connection ---------------------------------------------------------------------------------


class Socket(Protocol):
    """The parts of Starlette's WebSocket we use (tests pass a fake)."""

    async def receive_json(self) -> Any: ...
    async def send_json(self, data: Any) -> None: ...
    async def close(self, code: int = 1000, reason: str | None = None) -> None: ...


def origin_allowed(origin: str | None) -> bool:
    """Only the app's own pages may open a socket with someone's sign-in (no other site can borrow it)."""
    s = get_settings()
    if origin is None:
        return s.app_env != "production"  # native tools in development; browsers always send one
    return origin.rstrip("/") in {o.rstrip("/") for o in s.cors_origins}


_open: Counter[uuid.UUID] = Counter()  # live connections per person, in this process


async def serve(ws: Socket) -> None:
    """Run one live connection: sign-in first, then nudges out and pings both ways until it closes."""
    from app.db import SessionLocal
    from app.modules.accounts.models import User, UserStatus
    from app.modules.rooms import service as rooms
    from app.security.tokens import InvalidToken, decode_access_token

    try:
        first = await asyncio.wait_for(ws.receive_json(), AUTH_SECONDS)
        token = first.get("token") if isinstance(first, dict) and first.get("t") == "auth" else None
        claims = decode_access_token(str(token or ""))
    except (TimeoutError, InvalidToken, ValueError, TypeError, KeyError):
        await ws.close(4401, "sign in first")
        return

    async def still_signed_in() -> bool:
        async with SessionLocal() as db:
            u = await db.get(User, claims.user_id)
            return bool(u and u.token_version == claims.version and u.status == UserStatus.ACTIVE)

    async def current_room() -> uuid.UUID | None:
        async with SessionLocal() as db:
            return await rooms.current(db, claims.user_id)  # also says "still here" to the room

    if not await still_signed_in():
        await ws.close(4401, "sign in again")
        return

    if _open[claims.user_id] >= get_settings().live_connections_per_person:
        await ws.close(
            4429, "too many"
        )  # the app asks every few seconds instead, as on a blocked network
        return
    _open[claims.user_id] += 1
    try:
        await _run(ws, claims.user_id, still_signed_in, current_room)
    finally:
        _open[claims.user_id] -= 1
        if _open[claims.user_id] <= 0:
            del _open[claims.user_id]


async def _run(
    ws: Socket,
    user_id: uuid.UUID,
    still_signed_in: Callable[[], Awaitable[bool]],
    current_room: Callable[[], Awaitable[uuid.UUID | None]],
) -> None:
    q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=200)
    me = f"user:{user_id}"
    channels = {me, "rooms", "feed"}
    room = await current_room()
    if room:
        channels.add(f"room:{room}")
    hub.listen(q, channels)
    await ws.send_json({"t": "ready"})

    async def reader() -> None:
        # the app may also ask to follow one post's comments while it shows them
        while True:
            msg = await ws.receive_json()
            if not isinstance(msg, dict):
                continue
            if msg.get("t") == "watch":
                old = {c for c in channels if c.startswith("post:")}
                hub.stop_listening(q, old)
                channels.difference_update(old)
                post = msg.get("post")
                if isinstance(post, str) and len(post) <= 64:
                    with contextlib.suppress(ValueError):
                        channels.add(f"post:{uuid.UUID(post)}")
                        hub.listen(q, channels)

    async def writer() -> None:
        nonlocal room
        while True:
            try:
                event = await asyncio.wait_for(q.get(), PING_SECONDS)
            except TimeoutError:
                if not await still_signed_in():  # signed out everywhere, or account gone
                    await ws.close(4401, "signed out")
                    return
                await current_room()
                await ws.send_json({"t": "ping"})
                continue
            if event.get("c") == me and event.get("what") == "room":
                # they joined or left a room: follow the new one, stop following the old
                now = await current_room()
                if now != room:
                    if room:
                        hub.stop_listening(q, {f"room:{room}"})
                        channels.discard(f"room:{room}")
                    if now:
                        channels.add(f"room:{now}")
                        hub.listen(q, channels)
                    room = now
            await ws.send_json(event)

    tasks = [asyncio.create_task(reader()), asyncio.create_task(writer())]
    try:
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for t in tasks:
            t.cancel()
        for t in tasks:
            with contextlib.suppress(BaseException):
                await t
        hub.stop_listening(q, channels)


# --- the endpoint -----------------------------------------------------------------------------------

from fastapi import APIRouter, WebSocket, WebSocketDisconnect  # noqa: E402

router = APIRouter(tags=["live"])


@router.websocket("/v1/live")
async def live_socket(ws: WebSocket) -> None:
    """The app's live connection. Send {"t": "auth", "token": <access token>} first."""
    if not origin_allowed(ws.headers.get("origin")):
        await ws.close(4403, "not allowed")
        return
    await ws.accept()
    with contextlib.suppress(WebSocketDisconnect):
        await serve(ws)
