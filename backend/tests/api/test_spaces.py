import httpx
import pytest

from app.config import get_settings
from tests.helpers import bearer, signup

pytestmark = pytest.mark.usefixtures("seeded")


async def test_a_new_person_is_in_no_spaces_and_can_find_them(client: httpx.AsyncClient) -> None:
    h = bearer(await signup(client))
    assert (await client.get("/v1/spaces?joined=true", headers=h)).json() == []
    found = (await client.get("/v1/spaces/discover", headers=h)).json()
    assert {s["id"] for s in found} >= {"night-owls", "slow-mornings"}
    forming = next(s for s in found if s["id"] == "slow-mornings")
    assert forming == {
        **forming,
        "status": "forming",
        "members": 0,
        "min_members": get_settings().space_min_members,
        "joined": False,
    }
    assert next(s for s in found if s["id"] == "night-owls")["members"] is None


async def test_search_finds_by_title_or_about(client: httpx.AsyncClient) -> None:
    h = bearer(await signup(client))
    ids = [s["id"] for s in (await client.get("/v1/spaces/discover?q=recipes", headers=h)).json()]
    assert ids == ["learning-to-cook"]


async def test_join_and_leave_an_open_space(client: httpx.AsyncClient) -> None:
    h = bearer(await signup(client))
    r = await client.post("/v1/spaces/night-owls/join", headers=h)
    assert r.json() == {"status": "open"}
    assert [s["id"] for s in (await client.get("/v1/spaces?joined=true", headers=h)).json()] == [
        "night-owls"
    ]
    assert (
        await client.post("/v1/spaces/night-owls/join", headers=h)
    ).status_code == 200  # twice is fine
    assert (await client.post("/v1/spaces/night-owls/leave", headers=h)).status_code == 204
    assert (await client.get("/v1/spaces?joined=true", headers=h)).json() == []


async def test_unknown_space_is_404(client: httpx.AsyncClient) -> None:
    h = bearer(await signup(client))
    r = await client.post("/v1/spaces/nowhere/join", headers=h)
    assert r.status_code == 404
    assert r.json()["error"]["code"] == "not_found"


async def test_soft_cap_on_open_spaces(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "space_cap", 2)
    h = bearer(await signup(client))
    for slug in ("night-owls", "animals"):
        assert (await client.post(f"/v1/spaces/{slug}/join", headers=h)).status_code == 200
    r = await client.post("/v1/spaces/new-city/join", headers=h)
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "space_cap"
    # forming spaces are a waiting list, not a space you are in, so they do not count
    assert (await client.post("/v1/spaces/slow-mornings/join", headers=h)).json() == {
        "status": "forming"
    }


async def test_a_started_space_forms_then_opens_at_enough_people(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "space_min_members", 3)
    starter = bearer(await signup(client, 1))
    r = await client.post(
        "/v1/spaces",
        headers=starter,
        json={"title": "  Quiet   readers ", "about": "Books, slowly.", "colour": "#FFF1C7"},
    )
    assert r.status_code == 201
    assert r.json() == {"id": "quiet-readers"}
    mine = (await client.get("/v1/spaces/discover?q=quiet", headers=starter)).json()[0]
    assert mine == {
        **mine,
        "title": "Quiet readers",
        "status": "forming",
        "mine": True,
        "joined": True,
        "members": 1,
    }
    # the starter stays while it forms
    assert (await client.post("/v1/spaces/quiet-readers/leave", headers=starter)).json()["error"][
        "code"
    ] == "starter"

    second = bearer(await signup(client, 2))
    assert (await client.post("/v1/spaces/quiet-readers/join", headers=second)).json() == {
        "status": "forming"
    }
    third = bearer(await signup(client, 3))
    assert (await client.post("/v1/spaces/quiet-readers/join", headers=third)).json() == {
        "status": "open"
    }
    joined = (await client.get("/v1/spaces?joined=true", headers=starter)).json()
    assert [(s["id"], s["status"], s["members"]) for s in joined] == [
        ("quiet-readers", "open", None)
    ]


async def test_create_space_validates(client: httpx.AsyncClient) -> None:
    h = bearer(await signup(client))
    bad = await client.post("/v1/spaces", headers=h, json={"title": "ab", "colour": "#FFFFFF"})
    assert bad.json()["error"]["code"] == "title_short"
    taken = await client.post(
        "/v1/spaces", headers=h, json={"title": "Night Owls", "colour": "#FFFFFF"}
    )
    assert taken.status_code == 409
    assert taken.json()["error"]["code"] == "title_taken"
    colour = await client.post(
        "/v1/spaces", headers=h, json={"title": "Fine name", "colour": "red"}
    )
    assert colour.status_code == 422


async def test_one_person_cannot_start_endless_forming_spaces(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "space_forming_per_person", 1)
    h = bearer(await signup(client))
    assert (
        await client.post("/v1/spaces", headers=h, json={"title": "First one", "colour": "#FFFFFF"})
    ).status_code == 201
    r = await client.post(
        "/v1/spaces", headers=h, json={"title": "Second one", "colour": "#FFFFFF"}
    )
    assert r.json()["error"]["code"] == "too_many_forming"
