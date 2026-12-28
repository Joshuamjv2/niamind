"""A new space opens for posts and rooms once enough people are in it: the team's number."""

import httpx
import pytest

from tests.api.test_private import told
from tests.api.test_rooms import person
from tests.api.test_safety import staff

pytestmark = pytest.mark.usefixtures("seeded")
Headers = dict[str, str]
NEW = {
    "title": "Early runners",
    "about": "Running before the sun is up, slowly and together.",
    "colour": "#E4DDF5",
}
SLUG = "early-runners"


async def number(client: httpx.AsyncClient, team: Headers, n: int) -> None:
    r = await client.put("/v1/admin/limits", headers=team, json={"values": {"space_people": n}})
    assert r.status_code == 200, r.text


async def start(client: httpx.AsyncClient, team: Headers, h: Headers) -> None:
    assert (await client.post("/v1/spaces", headers=h, json=NEW)).status_code == 201
    r = await client.post(f"/v1/admin/spaces/{SLUG}/approve", headers=team)
    assert r.status_code == 204, r.text


async def post(client: httpx.AsyncClient, h: Headers) -> str:
    r = await client.post(
        "/v1/posts", headers=h, json={"space_id": SLUG, "kind": "words", "text": "morning"}
    )
    return "ok" if r.status_code == 201 else str(r.json()["error"]["code"])


async def gathering(client: httpx.AsyncClient, h: Headers) -> bool:
    return bool((await client.get(f"/v1/spaces/{SLUG}", headers=h)).json()["gathering"])


async def join(client: httpx.AsyncClient, h: Headers) -> None:
    r = await client.post(f"/v1/spaces/{SLUG}/join", headers=h, json={})
    assert r.status_code == 200, r.text


async def test_it_opens_when_enough_are_in_and_stays_open(client: httpx.AsyncClient) -> None:
    team = await staff(client, 9)
    a, b, c = [await person(client, n) for n in (1, 2, 3)]
    await number(client, team, 3)
    await start(client, team, a)
    assert await gathering(client, b)  # others find it and can join
    await join(client, b)
    assert await post(client, b) == "gathering"
    room = {"space_id": SLUG, "title": "Now", "cap": 4}
    assert (await client.post("/v1/rooms", headers=a, json=room)).status_code == 409
    await join(client, c)
    assert not await gathering(client, a) and await post(client, a) == "ok"
    assert "space_opened" in [k for k, _ in await told(client, b)]
    # leaving doesn't shut it, and neither does a bigger number
    await client.post(f"/v1/spaces/{SLUG}/leave", headers=c)
    await number(client, team, 20)
    assert await post(client, b) == "ok"


async def test_the_team_can_change_its_mind(client: httpx.AsyncClient) -> None:
    team, a = await staff(client, 9), await person(client, 1)
    await number(client, team, 20)
    await start(client, team, a)
    assert await gathering(client, a)
    await number(client, team, 1)  # nobody waits
    assert not await gathering(client, a) and await post(client, a) == "ok"
    for bad in (0, 51):
        r = await client.put(
            "/v1/admin/limits", headers=team, json={"values": {"space_people": bad}}
        )
        assert r.status_code == 422
