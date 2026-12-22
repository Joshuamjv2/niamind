import httpx
import pytest

from app.config import get_settings
from tests.helpers import bearer, signup

ABOUT = "Books, slowly, with tea and no pressure to finish anything."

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
        json={"title": "  Quiet   readers ", "about": ABOUT, "colour": "#FFF1C7"},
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
    # the starter heard about the one who joined the waiting list, then everyone but the last heard it opened
    told = (await client.get("/v1/updates", headers=starter)).json()["items"]
    assert [(u["kind"], u["data"].get("have")) for u in told] == [
        ("space_opened", None),
        ("space_waitlist", 2),
    ]
    assert (await client.get("/v1/updates", headers=second)).json()["items"][0][
        "kind"
    ] == "space_opened"
    assert (await client.get("/v1/updates", headers=third)).json()["items"] == []


async def test_create_space_validates(client: httpx.AsyncClient) -> None:
    h = bearer(await signup(client))
    bad = await client.post(
        "/v1/spaces", headers=h, json={"title": "ab", "about": ABOUT, "colour": "#FFFFFF"}
    )
    assert bad.json()["error"]["code"] == "title_short"
    taken = await client.post(
        "/v1/spaces", headers=h, json={"title": "Night Owls", "about": ABOUT, "colour": "#FFFFFF"}
    )
    assert taken.status_code == 409
    assert taken.json()["error"]["code"] == "title_taken"
    colour = await client.post(
        "/v1/spaces", headers=h, json={"title": "Fine name", "about": ABOUT, "colour": "red"}
    )
    assert colour.status_code == 422


async def test_one_person_cannot_start_endless_forming_spaces(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "space_forming_per_person", 1)
    h = bearer(await signup(client))
    assert (
        await client.post(
            "/v1/spaces",
            headers=h,
            json={"title": "First one", "about": ABOUT, "colour": "#FFFFFF"},
        )
    ).status_code == 201
    r = await client.post(
        "/v1/spaces", headers=h, json={"title": "Second one", "about": ABOUT, "colour": "#FFFFFF"}
    )
    assert r.json()["error"]["code"] == "too_many_forming"


async def test_a_space_needs_a_real_description(client: httpx.AsyncClient) -> None:
    h = bearer(await signup(client))
    r = await client.post(
        "/v1/spaces", headers=h, json={"title": "Tiny", "about": "Too short.", "colour": "#FFFFFF"}
    )
    assert r.status_code == 422


async def test_the_starter_shapes_their_space(client: httpx.AsyncClient) -> None:
    starter = bearer(await signup(client, 1))
    other = bearer(await signup(client, 2))
    r = await client.post(
        "/v1/spaces",
        headers=starter,
        json={
            "title": "Early coffee",
            "about": ABOUT,
            "colour": "#FFF1C7",
            "mark": "☕",
            "rules": [{"title": "Be kind", "detail": "Mornings are hard for some of us."}],
        },
    )
    slug = r.json()["id"]
    space = (await client.get("/v1/spaces/discover?q=early", headers=starter)).json()[0]
    assert (space["initial"], space["rules"]) == (
        "☕",
        [{"title": "Be kind", "detail": "Mornings are hard for some of us."}],
    )

    # only the starter can change it
    assert (
        await client.patch(f"/v1/spaces/{slug}", headers=other, json={"mark": "S"})
    ).status_code == 403
    longer = "Coffee, quiet and starting the day gently, together, before the world wakes up."
    r = await client.patch(
        f"/v1/spaces/{slug}",
        headers=starter,
        json={
            "title": "Gentle mornings",
            "about": longer,
            "mark": "s",
            "rules": [{"title": "No selling"}, {"title": "Be kind"}],
        },
    )
    assert r.status_code == 204
    space = (await client.get("/v1/spaces/discover?q=gentle", headers=starter)).json()[0]
    assert (space["id"], space["title"], space["about"], space["initial"]) == (
        slug,  # its address stays the same
        "Gentle mornings",
        longer,
        "S",
    )
    assert [x["title"] for x in space["rules"]] == ["No selling", "Be kind"]
    short = await client.patch(f"/v1/spaces/{slug}", headers=starter, json={"about": "Short."})
    assert short.status_code == 422
    taken = await client.patch(f"/v1/spaces/{slug}", headers=starter, json={"title": "Night owls"})
    assert taken.json()["error"]["code"] == "title_taken"


async def test_house_rules_are_agreed_to_when_joining(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "space_min_members", 2)
    starter = bearer(await signup(client, 1))
    slug = (
        await client.post(
            "/v1/spaces",
            headers=starter,
            json={
                "title": "Quiet readers",
                "about": ABOUT,
                "colour": "#FFF1C7",
                "rules": [{"title": "No spoilers"}],
            },
        )
    ).json()["id"]
    reader = bearer(await signup(client, 2))
    refused = await client.post(f"/v1/spaces/{slug}/join", headers=reader)
    assert refused.json()["error"]["code"] == "rules_unagreed"
    ok = await client.post(f"/v1/spaces/{slug}/join", headers=reader, json={"agree_rules": True})
    assert ok.json() == {"status": "open"}
    # a space without rules joins as before, no body needed
    assert (await client.post("/v1/spaces/night-owls/join", headers=reader)).status_code == 200


async def test_a_space_can_be_deleted_only_while_it_forms(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "space_min_members", 2)
    starter = bearer(await signup(client, 1))

    async def make(t: str) -> httpx.Response:
        return await client.post(
            "/v1/spaces", headers=starter, json={"title": t, "about": ABOUT, "colour": "#FFF1C7"}
        )

    first = (await make("Changed my mind")).json()["id"]
    other = bearer(await signup(client, 2))
    assert (await client.delete(f"/v1/spaces/{first}", headers=other)).status_code == 403
    assert (await client.delete(f"/v1/spaces/{first}", headers=starter)).status_code == 204
    assert (await client.get("/v1/spaces/discover?q=changed", headers=starter)).json() == []

    monkeypatch.setattr(get_settings(), "space_forming_per_person", 5)
    second = (await make("Here to stay")).json()["id"]
    await client.post(f"/v1/spaces/{second}/join", headers=other)  # it opens
    r = await client.delete(f"/v1/spaces/{second}", headers=starter)
    assert r.json()["error"]["code"] == "space_open"
