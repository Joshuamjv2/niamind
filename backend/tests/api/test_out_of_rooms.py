"""Out of a space is out of its rooms; and two quick taps are one."""

import asyncio
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from app.modules.emojis.words import is_usual
from tests.api.test_private import me, told
from tests.api.test_report_copies import keeper_of
from tests.api.test_rooms import open_room, person

pytestmark = pytest.mark.usefixtures("seeded")
Headers = dict[str, str]


async def into(client: httpx.AsyncClient, rid: str, *who: Headers) -> None:
    for h in who:
        assert (await client.post(f"/v1/rooms/{rid}/join", headers=h)).status_code == 204
        assert (await client.post("/v1/me/room/speak", headers=h)).status_code == 204


async def say(client: httpx.AsyncClient, h: Headers) -> str:
    r = await client.post("/v1/me/room/messages", headers=h, json={"text": "hello"})
    return "sent" if r.status_code == 201 else str(r.json()["error"]["code"])


async def take_out(client: httpx.AsyncClient, keeper: Headers, h: Headers) -> None:
    url = f"/v1/spaces/night-owls/members/{await me(client, h)}/remove"
    assert (await client.post(url, headers=keeper, json={})).status_code == 204


async def test_out_of_the_space_is_out_of_the_room(client: httpx.AsyncClient) -> None:
    keeper = await keeper_of(client, 1)
    a, b = await person(client, 2, "night-owls"), await person(client, 3, "night-owls")
    rid = await open_room(client, keeper)
    await into(client, rid, a, b)
    assert await say(client, a) == "sent"
    await take_out(client, keeper, a)
    assert (await client.post("/v1/spaces/night-owls/leave", headers=b)).status_code == 204
    for h in (a, b):
        assert await say(client, h) == "not_in_room"
        assert (await client.get(f"/v1/rooms/{rid}", headers=h)).status_code == 404
    assert await say(client, keeper) == "sent"  # the room goes on
    # a room of another space isn't touched
    c = await person(client, 4, "night-owls", "slow-walks")
    await open_room(client, c, space_id="slow-walks")
    await client.post("/v1/spaces/night-owls/leave", headers=c)
    assert await say(client, c) == "sent"


async def test_a_room_whose_only_host_is_gone_closes(client: httpx.AsyncClient) -> None:
    keeper = await keeper_of(client, 1)
    host, guest = await person(client, 2, "night-owls"), await person(client, 3, "night-owls")
    at = (datetime.now(UTC) + timedelta(hours=2)).isoformat()
    planned = await open_room(client, host, title="Later", starts_at=at)
    assert (await client.post(f"/v1/rooms/{planned}/going", headers=guest)).status_code == 200
    rid = await open_room(client, host)
    await into(client, rid, guest)
    await take_out(client, keeper, host)
    r = await client.patch("/v1/me/room", headers=host, json={"cap": 12})
    assert r.json()["error"]["code"] == "not_in_room"
    assert await say(client, guest) == "closing"  # the usual warning, not a sudden end
    assert (await client.get(f"/v1/rooms/{planned}", headers=guest)).status_code == 404
    assert "room_off" in [k for k, _ in await told(client, guest)]


async def test_listening_is_only_listening(client: httpx.AsyncClient) -> None:
    host, a = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    rid = await open_room(client, host)
    await client.post(f"/v1/rooms/{rid}/join", headers=a)

    async def note(h: Headers) -> int:
        r = await client.post("/v1/me/room/notes", headers=h, json={"text": "three good things"})
        return r.status_code

    assert await note(a) == 409
    await client.post("/v1/me/room/speak", headers=a)
    assert await note(a) == 204
    await client.post("/v1/me/room/close", headers=host)
    assert await note(a) == 409


async def test_waiting_needs_a_room_you_could_enter(client: httpx.AsyncClient) -> None:
    host, a = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    at = (datetime.now(UTC) + timedelta(hours=2)).isoformat()
    later = await open_room(client, host, title="Later", starts_at=at)
    locked = await open_room(client, host, private=True)
    for rid, code in ((later, "not_started"), (locked, "code_needed")):
        r = await client.post(f"/v1/rooms/{rid}/line", headers=a)
        assert r.json()["error"]["code"] == code


async def test_quick_taps(client: httpx.AsyncClient) -> None:
    host, a = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")

    async def thrice(url: str, h: Headers, **body: object) -> list[httpx.Response]:
        taps = [client.post(url, headers=h, json=body) for _ in range(3)]
        return list(await asyncio.gather(*taps))

    room = {"space_id": "night-owls", "title": "Once", "cap": 4}
    ids = {r.json()["id"] for r in await thrice("/v1/rooms", host, **room)}
    assert len(ids) == 1
    rid = ids.pop()
    assert {r.status_code for r in await thrice(f"/v1/rooms/{rid}/line", a)} == {200}
    ask = await thrice("/v1/circle/requests", a, to=await me(client, host))
    assert {r.json()["relation"] for r in ask} == {"asked"}
    space = {
        "title": "Twice over",
        "about": "Something long enough to say about this space here.",
        "colour": "#E4DDF5",
    }
    made = [r.status_code for r in await thrice("/v1/spaces", host, **space)]
    assert made.count(201) == 1 and max(made) < 500


@pytest.mark.parametrize("v", ["❤️", "👍🏾", "👩🏾‍🌾", "🇺🇬", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "1️⃣", "‼️", "☕", "✨", "©️", "↔️"])
def test_an_emoji(v: str) -> None:
    assert is_usual(v)


@pytest.mark.parametrize("v", ["\u202e", "\u200b", "\u0301" * 5, "——", "\ufdfd", "ok", "\ufe0f", "a👍", "👍 "])  # fmt: skip
def test_not_an_emoji(v: str) -> None:
    assert not is_usual(v)
