import httpx
import pytest

from app.config import get_settings
from tests.helpers import bearer, signup, spaces_open_at_once

ABOUT = "Books, slowly, with tea and no pressure to finish anything."

pytestmark = pytest.mark.usefixtures("seeded")


async def test_a_new_person_is_in_no_spaces_and_can_find_them(client: httpx.AsyncClient) -> None:
    h = bearer(await signup(client))
    assert (await client.get("/v1/spaces?joined=true", headers=h)).json() == []
    found = (await client.get("/v1/spaces/discover", headers=h)).json()
    assert {s["id"] for s in found} >= {"night-owls", "slow-mornings"}
    assert all(s["status"] == "open" and "members" not in s for s in found)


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


async def test_one_person_cannot_have_endless_spaces_waiting(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "spaces_waiting_per_person", 1)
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
    assert r.json()["error"]["code"] == "too_many_waiting"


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


async def test_house_rules_are_agreed_to_when_joining(client: httpx.AsyncClient) -> None:
    await spaces_open_at_once()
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


async def test_a_starter_can_delete_it_only_before_it_opens(client: httpx.AsyncClient) -> None:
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

    await spaces_open_at_once()
    second = (await make("Here to stay")).json()["id"]
    r = await client.delete(f"/v1/spaces/{second}", headers=starter)
    assert r.json()["error"]["code"] == "space_open"


async def test_inviting_friends_tells_them_once_and_you_nothing(client: httpx.AsyncClient) -> None:
    from tests.api.test_circle import friends
    from tests.api.test_circle import person as circle_person

    me = await circle_person(client, 1, "night-owls")
    friend = await circle_person(client, 2, "night-owls")
    inside = await circle_person(client, 3, "night-owls")
    stranger = await circle_person(client, 4, "night-owls")
    await friends(client, me, friend)
    await friends(client, me, inside)
    await spaces_open_at_once()
    about = "Bread, cakes and slow Sunday mornings in the kitchen."
    r = await client.post(
        "/v1/spaces",
        headers=me[0],
        json={"title": "Sunday bakers", "about": about, "colour": "#FFF1C7"},
    )
    slug = r.json()["id"]
    await client.post(f"/v1/spaces/{slug}/join", headers=inside[0])
    url = f"/v1/spaces/{slug}/invites"

    async def invites(h: dict[str, str]) -> list[dict[str, str]]:
        items = (await client.get("/v1/updates", headers=h)).json()["items"]
        return [u["data"] for u in items if u["kind"] == "space_invite"]

    left = await client.get(url, headers=me[0])
    assert [p["id"] for p in left.json()] == [friend[1]]  # not the one who is in it
    assert (await client.get(url, headers=friend[0])).status_code == 403
    for _ in range(2):
        r = await client.post(url, headers=me[0], json={"to": [friend[1], inside[1]]})
        assert r.status_code == 204, r.text
    (got,) = await invites(friend[0])
    assert (got["space"], got["title"]) == (slug, "Sunday bakers")
    assert await invites(inside[0]) == []  # already in it
    assert (await client.post(url, headers=me[0], json={"to": [stranger[1]]})).status_code == 403
    # only from inside the space
    assert (await client.post(url, headers=friend[0], json={"to": [me[1]]})).status_code == 403


async def test_a_dot_goes_once_you_have_looked_and_stays_gone(client: httpx.AsyncClient) -> None:
    a, b, c = [bearer(await signup(client, n)) for n in (1, 2, 3)]
    for h in (a, b, c):
        await client.post("/v1/spaces/night-owls/join", headers=h)

    async def fresh(h: dict[str, str]) -> bool:
        mine = (await client.get("/v1/spaces?joined=true", headers=h)).json()
        return bool(next(s for s in mine if s["id"] == "night-owls")["fresh"])

    async def post(text: str) -> None:
        body = {"space_id": "night-owls", "kind": "words", "text": text}
        assert (await client.post("/v1/posts", headers=a, json=body)).status_code == 201

    await post("one")
    assert await fresh(b) and await fresh(c) and not await fresh(a)
    r = await client.post("/v1/spaces/seen", headers=b, json={"spaces": ["night-owls", "nope"]})
    assert r.status_code == 204
    assert not await fresh(b) and await fresh(c)  # each person their own
    await post("two")
    assert await fresh(b)
    # nothing to see from someone you blocked: no dot for it either
    who = (await client.get("/v1/me", headers=a)).json()["id"]
    assert (await client.put(f"/v1/people/{who}/block", headers=c)).status_code < 300
    assert not await fresh(c)
