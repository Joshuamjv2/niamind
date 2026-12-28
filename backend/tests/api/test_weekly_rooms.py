"""Rooms that come round every week, with the same link."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from app.db import SessionLocal
from app.modules.rooms import service
from app.modules.rooms.models import Room
from app.modules.rooms.weekly import next_time
from tests.api.test_planned_rooms import at, kinds
from tests.api.test_rooms import open_room, person

pytestmark = pytest.mark.usefixtures("seeded")
Headers = dict[str, str]
WEEK = timedelta(days=7)


async def see(client: httpx.AsyncClient, h: Headers, rid: str) -> dict[str, Any] | None:
    r = await client.get(f"/v1/rooms/{rid}", headers=h)
    return dict(r.json()["room"]) if r.status_code == 200 else None


async def it_is_over(rid: str) -> datetime:
    """This week's has been: started an hour ago, its time is up, and the sweep comes by."""
    started = datetime.now(UTC) - timedelta(hours=1)
    async with SessionLocal() as db:
        await db.execute(
            update(Room)
            .where(Room.id == uuid.UUID(rid))
            .values(
                starts_at=started,
                ends_at=started + timedelta(minutes=30),
                closing_at=started + timedelta(minutes=30),
            )
        )
        await db.commit()
        await service.sweep(db)
    return started


async def open_now(rid: str) -> None:
    async with SessionLocal() as db:
        now = datetime.now(UTC) - timedelta(seconds=5)
        await db.execute(update(Room).where(Room.id == uuid.UUID(rid)).values(starts_at=now))
        await db.commit()


def test_the_same_time_by_the_hosts_clock() -> None:
    now = datetime(2027, 3, 10, tzinfo=UTC)
    kampala = datetime(2027, 3, 9, 13, tzinfo=UTC)
    assert next_time(kampala, "Africa/Kampala", now) == kampala + WEEK
    # 8 in the evening in New York before and after the clocks change there
    ny = datetime(2027, 3, 9, 1, tzinfo=UTC)
    after = next_time(ny, "America/New_York", datetime(2027, 3, 9, 3, tzinfo=UTC))
    assert after == ny + WEEK - timedelta(hours=1)
    # two weeks late: the next one still ahead
    assert next_time(kampala - 3 * WEEK, "Africa/Kampala", now) == kampala + WEEK
    # skipping one that hasn't happened
    assert next_time(now + timedelta(days=2), "nonsense", now) == now + timedelta(days=9)


async def test_it_comes_back_empty_with_the_same_link(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    rid = await open_room(
        client, host, starts_at=at(hours=2), weekly=True, minutes=30, private=True
    )
    first = await see(client, host, rid)
    assert first and first["weekly"] and first["code"]
    await open_now(rid)
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=host)).status_code == 204
    r = await client.post("/v1/me/room/messages", headers=host, json={"text": "only for tonight"})
    assert r.status_code < 300, r.text
    was = await it_is_over(rid)
    now = await see(client, host, rid)
    assert now and now["code"] == first["code"] and now["going"] and now["here"] == 0
    assert datetime.fromisoformat(now["starts_at"]) == was + WEEK
    assert datetime.fromisoformat(now["ends_at"]) == was + WEEK + timedelta(minutes=30)
    assert (await client.get("/v1/me/room", headers=host)).json() == {"id": None}
    async with SessionLocal() as db:
        from sqlalchemy import func, select

        from app.modules.rooms.models import RoomMessage

        said = select(func.count()).where(RoomMessage.room_id == uuid.UUID(rid))
        assert await db.scalar(said) == 0  # its chat went, as always
    assert "Every week" in (await client.get(f"/p/rooms/{rid}")).text


async def test_skip_a_week_or_stop_for_good(client: httpx.AsyncClient) -> None:
    host, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    rid = await open_room(client, host, starts_at=at(hours=2), weekly=True)
    first = await see(client, host, rid)
    assert first
    await client.post(f"/v1/rooms/{rid}/going", headers=b)
    r = await client.delete(f"/v1/rooms/{rid}?only_this=true", headers=host)
    assert r.status_code == 204, r.text
    then = await see(client, b, rid)
    assert then and not then["going"]
    gap = datetime.fromisoformat(then["starts_at"]) - datetime.fromisoformat(first["starts_at"])
    assert gap == WEEK
    assert await kinds(client, b) == ["room_skip"]
    assert (await client.delete(f"/v1/rooms/{rid}", headers=b)).status_code == 403
    assert (await client.delete(f"/v1/rooms/{rid}", headers=host)).status_code == 204
    assert await see(client, host, rid) is None


async def test_it_stops_when_nobody_comes_or_its_host_has_gone(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    rid = await open_room(client, host, starts_at=at(hours=2), weekly=True)
    await it_is_over(rid)
    await it_is_over(rid)
    assert await see(client, host, rid)
    await open_now(rid)  # someone comes: it starts counting again
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=host)).status_code == 204
    await client.post("/v1/me/room/leave", headers=host)
    for _ in range(3):
        assert await see(client, host, rid)
        await it_is_over(rid)
    assert await see(client, host, rid)
    await it_is_over(rid)
    assert await see(client, host, rid) is None

    rid = await open_room(client, host, starts_at=at(hours=2), weekly=True)
    await client.post("/v1/spaces/night-owls/leave", headers=host)
    b = await person(client, 2, "night-owls")
    assert await see(client, b, rid) is None


async def test_only_a_planned_room_repeats(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    rid = await open_room(client, host, weekly=True)
    room = await see(client, host, rid)
    assert room and not room["weekly"]
