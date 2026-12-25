"""Private spaces (ask, and a keeper lets you in) and private rooms (a code, like a meeting's)."""

import httpx
import pytest

from tests.api.test_circle import friends
from tests.api.test_rooms import open_room, person
from tests.api.test_safety import staff
from tests.helpers import bearer, signup

pytestmark = pytest.mark.usefixtures("seeded")
Headers = dict[str, str]
CHOIR = {
    "title": "Choir practice",
    "about": "Songs for Sunday, and nerves before a solo, for everyone who sings.",
    "colour": "#E4DDF5",
    "private": True,
}
S = "/v1/spaces/choir-practice"


async def choir(client: httpx.AsyncClient) -> tuple[Headers, Headers]:
    """A keeper with an open private space, and the team."""
    team = await staff(client, 9)
    await client.put("/v1/admin/approving", headers=team, json={"on": False})
    k = bearer(await signup(client, 1))
    r = await client.post("/v1/spaces", headers=k, json=CHOIR)
    assert r.json() == {"id": "choir-practice", "status": "open"}
    return k, team


async def told(client: httpx.AsyncClient, h: Headers) -> list[tuple[str, bool]]:
    items = (await client.get("/v1/updates", headers=h)).json()["items"]
    return [(u["kind"], bool(u["data"].get("more"))) for u in items]


async def me(client: httpx.AsyncClient, h: Headers) -> str:
    return str((await client.get("/v1/me", headers=h)).json()["id"])


async def befriend(client: httpx.AsyncClient, a: Headers, b: Headers) -> None:
    for h in (a, b):
        await client.post("/v1/spaces/night-owls/join", headers=h)
    await friends(client, (a, await me(client, a)), (b, await me(client, b)))


async def test_you_ask_and_a_keeper_lets_you_in(client: httpx.AsyncClient) -> None:
    k, _ = await choir(client)
    a, b = bearer(await signup(client, 2)), bearer(await signup(client, 3))
    (seen,) = (await client.get("/v1/spaces/discover?q=choir", headers=a)).json()
    assert (seen["private"], seen["asked"], seen["wants_in"]) == (True, None, [])
    assert (await client.post(f"{S}/join", headers=a)).json()["error"]["code"] == "ask_first"

    ask = {"words": " I sing alto. "}
    assert (await client.post(f"{S}/ask", headers=a, json=ask)).status_code == 204
    assert (await client.post(f"{S}/ask", headers=a, json=ask)).status_code == 204
    assert (await client.get(S, headers=a)).json()["asked"] == "waiting"
    assert await told(client, k) == [("space_ask", False)]
    await client.post(f"{S}/ask", headers=b, json={})
    assert await told(client, k) == [("space_ask", True)]  # one line, however many ask
    wants = (await client.get(S, headers=k)).json()["wants_in"]
    assert [w["words"] for w in wants] == ["I sing alto.", ""]
    ids = [w["person"]["id"] for w in wants]

    yes = {"people": ids[:1], "yes": True}
    assert (await client.post(f"{S}/asks", headers=b, json=yes)).status_code == 403
    assert (await client.post(f"{S}/asks", headers=k, json=yes)).status_code == 204
    assert (await client.get(S, headers=a)).json()["joined"] is True
    assert await told(client, a) == [("space_let_in", False)]
    await client.post(f"{S}/asks", headers=k, json={"people": ids, "yes": False})
    assert (await client.get(S, headers=b)).json()["asked"] == "not_now"
    assert await told(client, b) == [("space_not_now", False)]
    assert await told(client, k) == []  # nobody waits: it leaves the bell
    r = await client.post(f"{S}/ask", headers=b, json={})
    assert r.json()["error"]["code"] == "ask_later"

    # made public: whoever was asking is in, and anyone can join
    c, d = bearer(await signup(client, 4)), bearer(await signup(client, 5))
    await client.post(f"{S}/ask", headers=c, json={})
    await client.patch(S, headers=k, json={"private": False})
    assert (await client.get(S, headers=c)).json()["joined"] is True
    assert (await client.post(f"{S}/join", headers=d)).status_code == 200


async def test_what_is_inside_stays_inside(client: httpx.AsyncClient) -> None:
    k, _ = await choir(client)
    a, f = bearer(await signup(client, 2)), bearer(await signup(client, 3))
    await befriend(client, k, f)
    r = await client.post(
        "/v1/posts",
        headers=k,
        json={"space_id": "choir-practice", "kind": "words", "text": "Solo on Sunday."},
    )
    pid = r.json()["id"]
    assert (await client.get(f"/v1/posts/{pid}", headers=a)).status_code == 404
    assert (await client.get(f"/v1/posts/{pid}", headers=k)).json()["can_share"] is False
    assert (await client.post(f"/v1/posts/{pid}/share", headers=k, json={})).status_code == 403
    # shared while it was public: the page goes when it becomes private
    await client.patch(S, headers=k, json={"private": False})
    assert (await client.post(f"/v1/posts/{pid}/share", headers=k, json={})).status_code == 200
    assert (await client.get(f"/p/posts/{pid}")).status_code == 200
    await client.patch(S, headers=k, json={"private": True})
    assert (await client.get(f"/p/posts/{pid}")).status_code == 404
    page = (await client.get("/p/spaces/choir-practice")).text
    assert "Ask to join" in page and "noindex" in page
    assert "choir-practice" not in (await client.get("/p/sitemap-spaces.xml")).text


async def test_someone_a_keeper_invited_walks_in(client: httpx.AsyncClient) -> None:
    k, _ = await choir(client)
    f, g = bearer(await signup(client, 2)), bearer(await signup(client, 3))
    await befriend(client, k, f)
    await befriend(client, f, g)
    await client.post(f"{S}/invites", headers=k, json={"to": [await me(client, f)]})
    assert (await client.get(S, headers=f)).json()["invited"] is True
    assert (await client.post(f"{S}/join", headers=f)).status_code == 200
    # a member who isn't a keeper can invite too, but a keeper still decides
    await client.post(f"{S}/invites", headers=f, json={"to": [await me(client, g)]})
    assert (await client.get(S, headers=g)).json()["invited"] is False
    assert (await client.post(f"{S}/join", headers=g)).status_code == 403


async def test_a_private_room_opens_with_its_code(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    inside, outside = await person(client, 2, "night-owls"), bearer(await signup(client, 3))
    rid = await open_room(client, host, private=True)

    async def room(h: Headers) -> dict[str, object]:
        rooms = (await client.get("/v1/rooms", headers=h)).json()
        return next((r for r in rooms if r["id"] == rid), {})

    async def enter(h: Headers, code: str) -> httpx.Response:
        return await client.post("/v1/rooms/enter", headers=h, json={"code": code})

    code = str((await room(host))["code"])
    assert len(code) == 6 and code.isdigit()
    locked = await room(
        inside
    )  # in the space: it's there, with a lock, and nothing of what's in it
    assert (locked["private"], locked["let_in"], locked["code"]) == (True, False, None)
    assert locked["topic"] == "" and locked["faces"] == []
    assert await room(outside) == {}
    r = await client.post(f"/v1/rooms/{rid}/join", headers=inside)
    assert r.json()["error"]["code"] == "code_needed"

    wrong = f"{(int(code) + 1) % 10**6:06}"
    assert (await enter(inside, wrong)).json()["error"]["code"] == "wrong_code"
    for h in (inside, outside):  # the code is enough, in the space or not
        assert (await enter(h, f"{code[:3]} {code[3:]}")).json() == {"id": rid}
        assert (await client.post(f"/v1/rooms/{rid}/join", headers=h)).status_code == 204
    assert (await room(outside))["code"] is None  # only its host has it to give

    # a new code: the old one is dead, whoever is inside stays
    await client.post("/v1/me/room/leave", headers=inside)
    assert (await client.post("/v1/me/room/code", headers=outside)).status_code == 403
    fresh = (await client.post("/v1/me/room/code", headers=host)).json()["code"]
    assert fresh != code and (await enter(inside, code)).status_code == 404
    assert (await room(inside))["let_in"] is False
    assert (await client.get(f"/v1/rooms/{rid}", headers=outside)).json()["joined"] is True

    # guessing stops, even with the right one
    for _ in range(9):
        await enter(inside, wrong if wrong != fresh else "000000")
    assert (await enter(inside, fresh)).status_code == 429


async def test_a_blocked_person_cant_use_the_code(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    other = await person(client, 2, "night-owls")
    rid = await open_room(client, host, private=True)
    code = (await client.get(f"/v1/rooms/{rid}", headers=host)).json()["room"]["code"]
    r = await client.put(f"/v1/people/{await me(client, other)}/block", headers=host)
    assert r.status_code == 204
    r = await client.post("/v1/rooms/enter", headers=other, json={"code": code})
    assert r.json()["error"]["code"] == "wrong_code"


async def test_the_team_sees_everyone(client: httpx.AsyncClient) -> None:
    team = await staff(client, 9)
    for n in (1, 2, 3):
        await signup(client, n)
    h = bearer(await signup(client, 4))
    assert (await client.get("/v1/admin/people", headers=h)).status_code == 404

    async def names(q: str) -> list[str]:
        r = await client.get(f"/v1/admin/people{q}", headers=team)
        return [p["person"]["handle"] for p in r.json()]

    everyone = await names("")
    assert len(everyone) >= 5 and everyone[0].endswith("4")
    rest = (await client.get("/v1/admin/people", headers=team)).json()
    assert await names(f"?after={rest[1]['person']['id']}") == everyone[2:]
    assert await names("?show=suspended") == []
    await client.post(f"/v1/admin/people/{everyone[0].strip('@')}/suspend", headers=team)
    assert await names("?show=suspended") == everyone[:1]
    assert await names(f"?q={everyone[1].strip('@')}") == everyone[1:2]


async def test_the_team_sees_every_room_but_not_inside_private_ones(
    client: httpx.AsyncClient,
) -> None:
    k, team = await choir(client)
    rid = await open_room(client, k, space_id="choir-practice", title="Altos only", private=True)
    assert (await client.get("/v1/admin/rooms", headers=k)).status_code == 404  # the team only
    rooms = {r["id"]: r for r in (await client.get("/v1/admin/rooms", headers=team)).json()}
    seen = rooms[rid]
    assert (seen["title"], seen["space_name"], seen["here"]) == ("Altos only", "Choir practice", 1)
    assert (seen["private"], seen["let_in"], len(seen["hosts"])) == (True, False, 1)
    assert (seen["topic"], seen["faces"], seen["code"]) == ("", [], None)
    assert (await client.get(f"/v1/rooms/{rid}", headers=team)).status_code == 404  # still not in
