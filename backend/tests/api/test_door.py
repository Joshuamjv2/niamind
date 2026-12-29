"""Knocking on a room's door, being let in, and being removed for good."""

from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from app.db import SessionLocal
from app.modules.rooms import service
from app.modules.rooms.common import _now
from app.modules.rooms.models import Room, RoomKnock
from tests.api.test_circle import friends
from tests.api.test_private import me
from tests.api.test_rooms import open_room, person, porch_id

pytestmark = pytest.mark.usefixtures("seeded")
H = dict[str, str]


async def join(client: httpx.AsyncClient, h: H, rid: str) -> bool:
    """True: in. False: waiting."""
    r = await client.post(f"/v1/rooms/{rid}/join", headers=h)
    assert r.status_code == 200, r.text
    return not r.json()["waiting"]


async def look(client: httpx.AsyncClient, h: H, rid: str) -> dict[str, Any]:
    out: dict[str, Any] = (await client.get(f"/v1/rooms/{rid}", headers=h)).json()
    return out


async def door(client: httpx.AsyncClient, h: H, yes: bool, who: str | None = None) -> int:
    r = await client.post("/v1/me/room/door", headers=h, json={"who": who, "yes": yes})
    return r.status_code


async def test_a_host_lets_people_in_and_they_can_come_back(client: httpx.AsyncClient) -> None:
    host, b, c = [await person(client, n, "night-owls") for n in (1, 2, 3)]
    b_id, c_id = await me(client, b), await me(client, c)
    rid = await open_room(client, host)
    assert not await join(client, b, rid) and not await join(client, b, rid)
    assert not await join(client, c, rid)

    at_door = await look(client, host, rid)
    assert [k["id"] for k in at_door["knocks"]] == [b_id, c_id] and at_door["room"]["here"] == 1
    mine = await look(client, b, rid)
    assert (mine["door"], mine["joined"], mine["knocks"]) == ("waiting", False, [])
    assert mine["keeper"] == at_door["room"]["hosts"][0]["name"]
    assert await door(client, b, True) == 409  # not in the room, let alone its host

    assert await door(client, host, True, b_id) == 204
    assert (await look(client, b, rid))["keeper"] is None
    assert await join(client, b, rid)
    # only its hosts see who's listening
    assert [p["id"] for p in (await look(client, host, rid))["listeners"]] == [b_id]
    assert (await look(client, b, rid))["listeners"] == []
    await client.post("/v1/me/room/leave", headers=b)
    assert await join(client, b, rid)  # let in once is enough

    # not now: they're told, and knocking again does nothing for a while
    assert await door(client, host, False, c_id) == 204
    assert (await look(client, c, rid))["door"] == "not_now"
    await client.delete(f"/v1/rooms/{rid}/knock", headers=c)
    assert not await join(client, c, rid)
    assert (await look(client, host, rid))["knocks"] == []
    async with SessionLocal() as db:
        await db.execute(update(RoomKnock).values(no_at=_now() - timedelta(minutes=11)))
        await db.commit()
    assert not await join(client, c, rid)
    assert len((await look(client, host, rid))["knocks"]) == 1
    assert await door(client, host, True) == 204  # everyone
    assert await join(client, c, rid)


async def test_who_does_not_wait(client: httpx.AsyncClient) -> None:
    host, b, c = [await person(client, n, "night-owls") for n in (1, 2, 3)]
    rid = await open_room(client, host)
    assert await join(client, b, await porch_id(client, b))
    # someone who closed the app stops being at the door
    assert not await join(client, c, rid)
    async with SessionLocal() as db:
        await db.execute(update(RoomKnock).values(seen_at=_now() - timedelta(minutes=2)))
        await db.commit()
    assert (await look(client, host, rid))["knocks"] == []
    assert not await join(client, c, rid)
    await client.delete(f"/v1/rooms/{rid}/knock", headers=c)
    assert (await look(client, host, rid))["knocks"] == []
    # no host there: nobody waits for one
    await client.post("/v1/me/room/leave", headers=host)
    assert (await look(client, b, rid))["keeper"] is None
    assert await join(client, b, rid)
    assert await join(client, host, rid)
    assert not await join(client, c, rid)


async def test_the_code_then_the_door_but_not_for_someone_the_host_invited(
    client: httpx.AsyncClient,
) -> None:
    host = await person(client, 1, "night-owls")
    b, friend = await person(client, 2), await person(client, 3, "work-life")
    await client.post("/v1/spaces/work-life/join", headers=host)
    f_id = await me(client, friend)
    await friends(client, (host, await me(client, host)), (friend, f_id))
    rid = await open_room(client, host, private=True)
    code = (await look(client, host, rid))["room"]["code"]
    assert (await client.post("/v1/rooms/enter", headers=b, json={"code": code})).json()["id"]
    assert not await join(client, b, rid)
    r = await client.post(f"/v1/rooms/{rid}/invites", headers=host, json={"to": [f_id]})
    assert r.status_code == 204
    assert await join(client, friend, rid)


async def test_removed_is_for_good_the_next_weeks_too(client: httpx.AsyncClient) -> None:
    host, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    b_id, h_id = await me(client, b), await me(client, host)
    rid = await open_room(client, host, private=True)
    code = (await look(client, host, rid))["room"]["code"]
    await client.post("/v1/rooms/enter", headers=b, json={"code": code})
    await join(client, b, rid)
    gone = f"/v1/me/room/people/{b_id}"
    assert (await client.delete(gone, headers=host)).status_code == 404  # still at the door
    await door(client, host, True)
    assert await join(client, b, rid)
    assert (await client.delete(f"/v1/me/room/people/{h_id}", headers=b)).status_code == 403
    r = await client.delete(f"/v1/me/room/people/{h_id}", headers=host)
    assert r.json()["error"]["code"] == "is_host"
    assert (await client.delete(gone, headers=host)).status_code == 204

    async def shut_out() -> None:
        for r in (
            await client.post(f"/v1/rooms/{rid}/join", headers=b),
            await client.get(f"/v1/rooms/{rid}", headers=b),
            await client.post("/v1/rooms/enter", headers=b, json={"code": code}),
        ):
            assert (r.status_code, r.json()["error"]["code"]) == (403, "removed")
        assert rid not in [r["id"] for r in (await client.get("/v1/rooms", headers=b)).json()]

    assert (await client.get("/v1/me/room", headers=b)).json() == {"id": None}
    assert (await look(client, host, rid))["room"]["here"] == 1
    await shut_out()
    # its week is over and the next one is planned: the same room, still shut to them
    async with SessionLocal() as db:
        now = _now()
        await db.execute(
            update(Room)
            .where(Room.id == rid)
            .values(
                weekly_tz="Africa/Kampala",
                weekly_minutes=60,
                starts_at=now - timedelta(hours=1),
                closing_at=now - timedelta(minutes=5),
            )
        )
        await db.commit()
        await service.sweep(db)
    assert (await look(client, host, rid))["room"]["starts_at"]
    await shut_out()


async def test_a_host_can_leave_the_door_open(client: httpx.AsyncClient) -> None:
    host, b, c = [await person(client, n, "night-owls") for n in (1, 2, 3)]
    rid = await open_room(client, host, private=True, knock=False)
    room = (await look(client, host, rid))["room"]
    assert room["knock"] is False
    r = await client.post(f"/v1/rooms/{rid}/join", headers=b)
    assert r.json()["error"]["code"] == "code_needed"  # the code still counts
    for h in (b, c):
        await client.post("/v1/rooms/enter", headers=h, json={"code": room["code"]})
    assert await join(client, b, rid)
    assert (await client.put("/v1/me/room/knock", headers=b, json={"on": True})).status_code == 403
    assert (
        await client.put("/v1/me/room/knock", headers=host, json={"on": True})
    ).status_code == 204
    assert not await join(client, c, rid)
    # turned off again while someone waits: nobody has to let them in any more
    await client.put("/v1/me/room/knock", headers=host, json={"on": False})
    assert (await look(client, c, rid))["keeper"] is None
    assert await join(client, c, rid)
