import httpx
import pytest

from tests.api.test_team import make_staff
from tests.helpers import bearer, signup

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
    assert (await client.get("/v1/me/interests", headers=me)).json() == []
    # with nothing picked, spaces for you are still there (the liveliest)
    plain = (await client.get("/v1/spaces/for-you", headers=me)).json()
    assert plain and all(not s["joined"] for s in plain)

    r = await client.put("/v1/me/interests", headers=me, json={"topics": ["cooking", "parenting"]})
    assert r.json() == ["cooking", "parenting"]  # in the list's order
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
    assert (await client.put("/v1/me/interests", headers=me, json={"topics": []})).json() == []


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
