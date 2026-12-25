"""Rooms planned for later: reminders that really go, and a host who can move the room or call it off."""

import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, func, select, update

from app.config import get_settings
from app.db import SessionLocal
from app.modules.push import service as push
from app.modules.push import webpush
from app.modules.push.models import PushWaiting
from app.modules.rooms import service
from app.modules.rooms.models import Room, RoomGoing
from tests.api.test_push import Browser, Post
from tests.api.test_rooms import open_room, person

pytestmark = pytest.mark.usefixtures("seeded")
Headers = dict[str, str]


def at(**ahead: float) -> str:
    return (datetime.now(UTC) + timedelta(**ahead)).isoformat()


async def bell(client: httpx.AsyncClient, h: Headers) -> list[dict[str, Any]]:
    items = (await client.get("/v1/updates", headers=h)).json()["items"]
    return [{"kind": u["kind"], **u["data"]} for u in items if u["kind"].startswith("room_")]


async def kinds(client: httpx.AsyncClient, h: Headers) -> list[str]:
    return [u["kind"] for u in await bell(client, h)]


async def starts(rid: str, **ahead: float) -> None:
    async with SessionLocal() as db:
        when = datetime.now(UTC) + timedelta(**ahead)
        await db.execute(update(Room).where(Room.id == uuid.UUID(rid)).values(starts_at=when))
        await db.commit()


async def remind() -> int:
    async with SessionLocal() as db:
        return await service.remind(db)


async def test_told_ten_minutes_before_and_when_it_opens(client: httpx.AsyncClient) -> None:
    host, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    c = await person(client, 3, "night-owls")  # never said they'd come
    rid = await open_room(client, host, starts_at=at(hours=2))
    assert (await client.post(f"/v1/rooms/{rid}/going", headers=b)).json() == {"on": True}
    assert await remind() == 0 and await bell(client, b) == []

    await starts(rid, minutes=9)
    assert await remind() == 1 and await remind() == 0  # once
    [soon] = await bell(client, b)
    assert (soon["kind"], soon["room"], soon["title"]) == ("room_soon", rid, "Late, quiet")
    assert await kinds(client, host) == ["room_soon"]

    await starts(rid, seconds=-5)
    assert await remind() == 1 and await remind() == 0
    assert await kinds(client, b) == await kinds(client, host) == ["room_open"]  # in its place
    assert await kinds(client, c) == []
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=b)).status_code == 204
    r = await client.post(f"/v1/rooms/{rid}/going", headers=c)
    assert r.json()["error"]["code"] == "already_open"


async def test_no_reminder_after_changing_your_mind_or_leaving(client: httpx.AsyncClient) -> None:
    host, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    c = await person(client, 3, "night-owls")
    rid = await open_room(client, host, starts_at=at(hours=2))
    for h in (b, c, b):  # b takes it back
        await client.post(f"/v1/rooms/{rid}/going", headers=h)
    await client.post("/v1/spaces/night-owls/leave", headers=c)
    await starts(rid, minutes=5)
    await remind()
    assert await kinds(client, b) == await kinds(client, c) == []
    assert await kinds(client, host) == ["room_soon"]


async def test_the_worker_was_off(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    rid = await open_room(client, host, starts_at=at(hours=2))
    await starts(rid, minutes=-30)
    assert await remind() == 1 and await kinds(client, host) == []  # too late to be any use


async def test_planned_a_few_minutes_away(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    rid = await open_room(client, host, starts_at=at(minutes=5))
    assert await remind() == 0  # they only just chose it
    await starts(rid, seconds=-1)
    await remind()
    assert await kinds(client, host) == ["room_open"]


async def test_moving_and_calling_off(client: httpx.AsyncClient) -> None:
    host, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    rid = await open_room(client, host, starts_at=at(hours=2), minutes=30)
    await client.post(f"/v1/rooms/{rid}/going", headers=b)
    await starts(rid, minutes=9)
    await remind()

    async def move(h: Headers, when: str) -> httpx.Response:
        return await client.patch(f"/v1/rooms/{rid}", headers=h, json={"starts_at": when})

    assert (await move(b, at(hours=5))).json()["error"]["code"] == "not_host"
    assert (await move(host, at(hours=-1))).json()["error"]["code"] == "too_soon"
    assert (await move(host, at(days=8))).json()["error"]["code"] == "too_far"
    assert (await move(host, "2026-12-30T10:00:00")).status_code == 422  # whose ten o'clock?
    async with SessionLocal() as db:
        was = await db.get_one(Room, uuid.UUID(rid))
        lasts = (was.ends_at or was.created_at) - (was.starts_at or was.created_at)
    assert (await move(host, at(hours=5))).status_code == 204
    assert await kinds(client, b) == ["room_moved"] and await kinds(client, host) == []
    async with SessionLocal() as db:
        room = await db.get_one(Room, uuid.UUID(rid))
        assert room.reminded == 0 and room.ends_at and room.starts_at
        assert room.ends_at - room.starts_at == lasts
    await starts(rid, minutes=9)  # and it's told again
    await remind()
    assert await kinds(client, b) == ["room_soon"]

    r = await client.delete(f"/v1/rooms/{rid}", headers=b)
    assert r.json()["error"]["code"] == "not_host"
    assert (await client.delete(f"/v1/rooms/{rid}", headers=host)).status_code == 204
    assert await kinds(client, b) == ["room_off"] and await kinds(client, host) == []
    assert (await client.get(f"/v1/rooms/{rid}", headers=b)).status_code == 404

    now = await open_room(client, host)
    assert (await client.delete(f"/v1/rooms/{now}", headers=host)).json()["error"][
        "code"
    ] == "already_open"


async def test_a_private_room_needs_its_code_first(client: httpx.AsyncClient) -> None:
    host, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    rid = await open_room(client, host, starts_at=at(hours=2), private=True)
    r = await client.post(f"/v1/rooms/{rid}/going", headers=b)
    assert r.status_code == 403 and r.json()["error"]["code"] == "code_needed"


async def test_a_time_gone_by(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    body = {"space_id": "night-owls", "title": "x", "cap": 4, "starts_at": at(hours=-3)}
    r = await client.post("/v1/rooms", headers=host, json=body)
    assert r.status_code == 422 and r.json()["error"]["code"] == "too_soon"


async def test_on_the_phone_at_night_too(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "vapid_private_key", webpush.new_private_key())
    monkeypatch.setattr(push, "wait_until", lambda now, tz: now + timedelta(hours=8))  # night
    host = await person(client, 1, "night-owls")
    phone, post = Browser(1), Post()
    r = await client.put("/v1/push/device", headers=host, json=phone.body())
    assert r.status_code == 204

    async def got() -> dict[str, str]:
        n = len(post.got)
        async with SessionLocal() as db:
            assert await push.send_due(db, post.http) == 1
        assert len(post.got) == n + 1
        return phone.open(post.got[-1].content)

    rid = await open_room(client, host, starts_at=at(hours=2))
    await starts(rid, minutes=9)
    await remind()
    soon = await got()
    assert soon["body"] == "Late, quiet starts in 10 minutes" and soon["url"] == f"/rooms/{rid}"
    await starts(rid, seconds=-1)
    await remind()
    opened = await got()
    assert opened["body"] == "Late, quiet is open" and opened["tag"] == soon["tag"]

    # changed their mind between the reminder and its sending: nothing goes
    rid = await open_room(client, host, starts_at=at(hours=2), title="Another")
    await starts(rid, minutes=9)
    await remind()
    async with SessionLocal() as db:
        await db.execute(delete(RoomGoing).where(RoomGoing.room_id == uuid.UUID(rid)))
        await db.commit()
        assert await push.send_due(db, post.http) == 0
        assert await db.scalar(select(func.count()).select_from(PushWaiting)) == 0


def test_words_without_names() -> None:
    rid = uuid.uuid4()
    said = push.words("room_soon", "Grief circle", True, rid)
    assert "Grief" not in json.dumps(said) and said["body"] == "A room starts in 10 minutes"
    assert push.words("room_off", "Tea", False, rid)["url"] == "/updates"
