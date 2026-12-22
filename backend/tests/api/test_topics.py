import httpx
import pytest

from tests.api.test_team import make_staff
from tests.helpers import bearer, signup, spaces_open_at_once

ABOUT = "We meet and draw the city together. Bring a pen, any pen."

pytestmark = pytest.mark.usefixtures("seeded")


async def test_topics_are_one_list_and_starter_spaces_have_some(client: httpx.AsyncClient) -> None:
    me = bearer(await signup(client, 1))
    topics = (await client.get("/v1/topics", headers=me)).json()
    names = {t["id"]: t["name"] for t in topics}
    assert names["reading"] == "Reading & books" and names["drawing"] == "Drawing & art"
    found = (await client.get("/v1/spaces/discover?q=night", headers=me)).json()
    owls = next(s for s in found if s["id"] == "night-owls")
    assert owls["topics"] == ["sleep", "alone"]


async def test_interests_are_private_and_order_spaces_for_you(client: httpx.AsyncClient) -> None:
    me = bearer(await signup(client, 1))
    assert (await client.get("/v1/me/interests", headers=me)).json() == {"topics": [], "own": []}
    # with nothing picked, spaces for you are still there (the liveliest)
    plain = (await client.get("/v1/spaces/for-you", headers=me)).json()
    assert plain and all(not s["joined"] for s in plain)

    r = await client.put("/v1/me/interests", headers=me, json={"topics": ["cooking", "parenting"]})
    assert r.json()["topics"] == ["cooking", "parenting"]  # in the list's order
    first = [s["id"] for s in (await client.get("/v1/spaces/for-you", headers=me)).json()][:2]
    assert set(first) == {"learning-to-cook", "tired-parents"}
    # spaces you're in are never suggested
    assert (
        await client.post("/v1/spaces/learning-to-cook/join", headers=me, json={})
    ).status_code == 200
    again = [s["id"] for s in (await client.get("/v1/spaces/for-you", headers=me)).json()]
    assert "learning-to-cook" not in again and again[0] == "tired-parents"
    # unknown topics are refused; none is fine
    bad = await client.put("/v1/me/interests", headers=me, json={"topics": ["astrology"]})
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "unknown_topic"
    assert (await client.put("/v1/me/interests", headers=me, json={"topics": []})).json()[
        "topics"
    ] == []


async def test_a_space_says_what_it_is_about(client: httpx.AsyncClient) -> None:
    starter = bearer(await signup(client, 1))
    r = await client.post(
        "/v1/spaces",
        headers=starter,
        json={
            "title": "Sketch tours",
            "about": ABOUT,
            "colour": "#FBD8C4",
            "topics": ["drawing", "walking"],
        },
    )
    assert r.status_code == 201, r.text
    slug = r.json()["id"]

    async def about() -> list[str]:
        found = (await client.get("/v1/spaces/discover?q=sketch", headers=starter)).json()
        return list(next(s for s in found if s["id"] == slug)["topics"])

    assert await about() == ["drawing", "walking"]
    four = await client.patch(
        f"/v1/spaces/{slug}",
        headers=starter,
        json={"topics": ["drawing", "walking", "making", "nature"]},
    )
    assert four.status_code == 422
    ok = await client.patch(f"/v1/spaces/{slug}", headers=starter, json={"topics": ["drawing"]})
    assert ok.status_code == 204 and await about() == ["drawing"]


async def test_the_team_keeps_the_list(client: httpx.AsyncClient) -> None:
    data = await signup(client, 1)
    me = bearer(data)
    assert (await client.get("/v1/admin/topics", headers=me)).status_code == 404  # the team only
    await make_staff(data)
    added = await client.post("/v1/admin/topics", headers=me, json={"name": "Board games"})
    assert added.status_code == 201 and added.json()["id"] == "board-games"
    again = await client.post("/v1/admin/topics", headers=me, json={"name": "board games"})
    assert again.status_code == 409
    assert (
        await client.patch("/v1/admin/topics/board-games", headers=me, json={"hidden": True})
    ).status_code == 204
    offered = [t["id"] for t in (await client.get("/v1/topics", headers=me)).json()]
    assert "board-games" not in offered
    listed = {t["id"]: t for t in (await client.get("/v1/admin/topics", headers=me)).json()}
    assert listed["board-games"]["hidden"] is True and listed["sleep"]["spaces"] >= 2


async def test_people_write_their_own_and_the_team_sorts_them(client: httpx.AsyncClient) -> None:
    team_data = await signup(client, 9)
    await make_staff(team_data)
    team = bearer(team_data)
    a = bearer(await signup(client, 1))
    b = bearer(await signup(client, 2))
    c = bearer(await signup(client, 3))

    topics = (await client.get("/v1/topics", headers=a)).json()
    assert {t["kind"] for t in topics} == {"enjoy", "life"}
    assert next(t for t in topics if t["id"] == "sleep")["kind"] == "life"

    r = await client.put(
        "/v1/me/interests", headers=a, json={"topics": ["reading"], "own": [" Chess ", "Writing"]}
    )
    # words that already name a topic become that topic
    assert r.json() == {"topics": ["reading", "writing"], "own": ["Chess"]}
    await client.put("/v1/me/interests", headers=b, json={"topics": [], "own": ["chess club"]})
    await client.put("/v1/me/interests", headers=c, json={"topics": [], "own": ["Pottery"]})
    # a space's starter can add their own words too
    await spaces_open_at_once()
    made = await client.post(
        "/v1/spaces",
        headers=c,
        json={"title": "Board game nights", "colour": "#F5C242", "own_topics": ["Chess"]},
    )
    assert made.status_code == 201, made.text
    slug = made.json()["id"]
    mine = (await client.get(f"/v1/spaces/{slug}", headers=c)).json()
    assert mine["own_topics"] == ["Chess"]
    assert (await client.get(f"/v1/spaces/{slug}", headers=a)).json()["own_topics"] == []

    assert (await client.get("/v1/admin/topics/suggestions", headers=a)).status_code == 404
    waiting = (await client.get("/v1/admin/topics/suggestions", headers=team)).json()
    chess = waiting[0]
    assert (chess["words"], chess["people"], chess["spaces"]) == ("Chess", 2, 1)
    assert set(chess["spellings"]) == {"chess", "chess club"}
    assert [w["words"] for w in waiting[1:]] == ["Pottery"]

    r = await client.post(
        "/v1/admin/topics/suggestions/add",
        headers=team,
        json={"spellings": chess["spellings"], "name": "Chess & board games"},
    )
    assert r.status_code == 201
    new = r.json()["id"]
    assert new in (await client.get("/v1/me/interests", headers=b)).json()["topics"]
    assert (await client.get("/v1/me/interests", headers=a)).json()["own"] == []
    assert new in (await client.get(f"/v1/spaces/{slug}", headers=c)).json()["topics"]

    r = await client.post(
        "/v1/admin/topics/suggestions/merge",
        headers=team,
        json={"spellings": ["pottery"], "into": "making"},
    )
    assert r.status_code == 204
    assert "making" in (await client.get("/v1/me/interests", headers=c)).json()["topics"]
    assert (await client.get("/v1/admin/topics/suggestions", headers=team)).json() == []
