"""Inviting people to a room: friends under their bell, anyone else with a link."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from app.db import SessionLocal
from app.modules.push import service as push
from app.modules.rooms.models import Room
from tests.api.test_circle import friends
from tests.api.test_planned_rooms import at, bell
from tests.api.test_private import me
from tests.api.test_rooms import open_room, person

pytestmark = pytest.mark.usefixtures("seeded")
Headers = dict[str, str]
TOPIC = "slow week"


async def pal(client: httpx.AsyncClient, n: int, *spaces: str) -> tuple[Headers, str]:
    h = await person(client, n, "work-life", *spaces)  # where they all know each other from
    return h, await me(client, h)


async def invite(client: httpx.AsyncClient, h: Headers, rid: str, *to: str) -> httpx.Response:
    return await client.post(f"/v1/rooms/{rid}/invites", headers=h, json={"to": list(to)})


async def invited(client: httpx.AsyncClient, h: Headers) -> list[dict[str, Any]]:
    return [u for u in await bell(client, h) if u["kind"] == "room_invite"]


async def test_a_friend_outside_the_space(client: httpx.AsyncClient) -> None:
    host, sam = await pal(client, 1, "night-owls"), await pal(client, 2)
    ruth = await pal(client, 3, "night-owls")
    await friends(client, host, sam)
    await friends(client, host, ruth)
    rid = await open_room(client, host[0], starts_at=at(hours=3))
    could = (await client.get(f"/v1/rooms/{rid}/invites", headers=host[0])).json()
    assert {p["id"] for p in could} == {sam[1], ruth[1]}
    for _ in range(2):  # told once
        assert (await invite(client, host[0], rid, sam[1], ruth[1])).status_code == 204
    (got,) = await invited(client, sam[0])
    assert got["title"] == "Late, quiet" and got["room"] == rid and got["starts_at"]
    # a new time reaches those who were invited; called off, there's nothing to come to
    r = await client.patch(f"/v1/rooms/{rid}", headers=host[0], json={"starts_at": at(hours=5)})
    assert r.status_code == 204, r.text
    (moved,) = await invited(client, sam[0])
    assert moved["starts_at"] > got["starts_at"]

    # not in the space yet: enough to know what they'd join it for, and nothing more
    assert (await client.get(f"/v1/rooms/{rid}", headers=sam[0])).status_code == 404
    seen = (await client.get(f"/v1/rooms/{rid}/outside", headers=sam[0])).json()
    assert (seen["title"], seen["space_id"]) == ("Late, quiet", "night-owls")
    await client.post("/v1/spaces/night-owls/join", headers=sam[0])
    assert (await client.get(f"/v1/rooms/{rid}", headers=sam[0])).status_code == 200
    # someone who isn't a friend can't be invited, and someone outside can't invite
    other = await pal(client, 4)
    assert (await invite(client, host[0], rid, other[1])).status_code == 403
    assert (await invite(client, other[0], rid, sam[1])).status_code == 404

    await client.delete(f"/v1/rooms/{rid}", headers=host[0])
    assert await invited(client, ruth[0]) == []


async def test_a_listening_friend_is_not_given_away(client: httpx.AsyncClient) -> None:
    host, sam = await pal(client, 1, "night-owls"), await pal(client, 2, "night-owls")
    await friends(client, host, sam)
    rid = await open_room(client, host[0])
    await client.post(f"/v1/rooms/{rid}/join", headers=sam[0])
    url = f"/v1/rooms/{rid}/invites"
    assert [p["id"] for p in (await client.get(url, headers=host[0])).json()] == [sam[1]]
    await client.post("/v1/me/room/speak", headers=sam[0])
    assert (await client.get(url, headers=host[0])).json() == []


async def test_a_private_room_only_its_host_invites(client: httpx.AsyncClient) -> None:
    host, sam = await pal(client, 1, "night-owls"), await pal(client, 2)
    ruth = await pal(client, 3, "night-owls")
    await friends(client, host, sam)
    await friends(client, ruth, sam)
    rid = await open_room(client, host[0])
    await client.post(f"/v1/rooms/{rid}/join", headers=ruth[0])
    assert (await client.post("/v1/me/room/private", headers=ruth[0])).status_code == 403
    code = (await client.post("/v1/me/room/private", headers=host[0])).json()["code"]
    assert len(code) == 6
    # whoever was in can come back
    await client.post("/v1/me/room/leave", headers=ruth[0])
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=ruth[0])).status_code == 200
    assert (await invite(client, ruth[0], rid, sam[1])).status_code == 403
    assert (await client.get(f"/v1/rooms/{rid}/outside", headers=sam[0])).status_code == 404
    # its host's invite is the way in: no code to type, no space to join
    assert (await invite(client, host[0], rid, sam[1])).status_code == 204
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=sam[0])).status_code == 200


async def test_blocked_by_the_host_hears_nothing(client: httpx.AsyncClient) -> None:
    host, ruth = await pal(client, 1, "night-owls"), await pal(client, 2, "night-owls")
    sam = await pal(client, 3)
    await friends(client, ruth, sam)
    rid = await open_room(client, host[0])
    r = await client.put(f"/v1/people/{sam[1]}/block", headers=host[0])
    assert r.status_code < 300, r.text
    assert (await invite(client, ruth[0], rid, sam[1])).status_code == 204
    assert await invited(client, sam[0]) == []
    assert (await client.get(f"/v1/rooms/{rid}/outside", headers=sam[0])).status_code == 404


async def test_its_page(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    rid = await open_room(client, host, starts_at=at(hours=3), minutes=30)
    page = await client.get(f"/p/rooms/{rid}?in=night-owls")
    assert page.status_code == 200 and page.headers["cache-control"] == "no-store"
    for part in ("Late, quiet", TOPIC, "30 minutes", "Kampala time", "Night owls", "noindex"):
        assert part in page.text, part
    assert f"/come/{rid}?in=night-owls" in page.text
    name = (await client.get("/v1/me", headers=host)).json()["display_name"]
    assert name not in page.text
    await client.delete(f"/v1/rooms/{rid}", headers=host)

    rid = await open_room(client, host, private=True)
    code = (await client.get(f"/v1/rooms/{rid}", headers=host)).json()["room"]["code"]
    page = await client.get(f"/p/rooms/{rid}?code={code}")
    assert "A private room" in page.text and f"code={code}" in page.text
    assert "Late, quiet" not in page.text and TOPIC not in page.text
    assert "Night owls" not in page.text
    page = await client.get(f"/p/rooms/{rid}")  # what its host shares: the code goes apart from it
    assert code not in page.text and "code=ask" in page.text and "need its code" in page.text

    async with SessionLocal() as db:
        ago = datetime.now(UTC) - timedelta(minutes=1)
        await db.execute(update(Room).where(Room.id == uuid.UUID(rid)).values(ends_at=ago))
        await db.commit()
    page = await client.get(f"/p/rooms/{rid}?in=night-owls")
    assert page.status_code == 404 and "This room has ended" in page.text
    assert "See Night owls" in page.text


def test_what_the_phone_says() -> None:
    about = uuid.uuid4()
    said = push.words("room_invite", "Sam invited you to Late, quiet", False, about)
    assert said == {"body": "Sam invited you to Late, quiet", "url": f"/rooms/{about}"}
    assert "Sam" not in push.words("room_invite", "Sam invited you to x", True, about)["body"]
