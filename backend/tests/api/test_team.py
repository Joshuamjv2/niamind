"""The Niamind team: setting up spaces, putting people in charge of them, and photos on spaces."""

from typing import Any

import httpx
import pytest
from sqlalchemy import update

from app.db import SessionLocal
from app.modules.accounts.models import User
from app.modules.media.storage import LocalStorage
from tests.api.test_media import upload
from tests.helpers import bearer, make_image, signup

ABOUT = "Books, slowly, with tea and no pressure to finish anything at all."


async def make_staff(data: dict[str, Any]) -> None:
    async with SessionLocal() as db:
        await db.execute(
            update(User).where(User.handle == data["user"]["handle"]).values(is_staff=True)
        )
        await db.commit()


@pytest.fixture
async def team(client: httpx.AsyncClient) -> dict[str, str]:
    data = await signup(client, 1)
    await make_staff(data)
    return bearer(data)


async def space(client: httpx.AsyncClient, h: dict[str, str], q: str) -> dict[str, Any]:
    found: list[dict[str, Any]] = (await client.get("/v1/admin/spaces", headers=h)).json()
    return next(s for s in found if q in s["title"].lower())


async def test_staff_is_told_and_others_cannot_see_the_admin_pages(
    client: httpx.AsyncClient, team: dict[str, str]
) -> None:
    assert (await client.get("/v1/me", headers=team)).json()["is_staff"] is True
    someone = bearer(await signup(client, 2))
    assert (await client.get("/v1/me", headers=someone)).json()["is_staff"] is False
    assert (await client.get("/v1/admin/spaces", headers=someone)).status_code == 404
    r = await client.post("/v1/admin/spaces/x/keepers", headers=someone, json={"handle": "a"})
    assert r.status_code == 404
    assert (await client.get("/v1/admin/spaces")).status_code == 401
    # nobody can make themselves staff
    r = await client.patch("/v1/me/profile", headers=someone, json={"is_staff": True})
    assert r.status_code == 422


async def test_a_team_space_opens_at_once(client: httpx.AsyncClient, team: dict[str, str]) -> None:
    r = await client.post(
        "/v1/spaces",
        headers=team,
        json={"title": "Quiet readers", "about": ABOUT, "colour": "#FFF1C7"},
    )
    assert r.status_code == 201
    s = await space(client, team, "quiet")
    assert s["status"] == "open" and s["can_edit"] and s["can_delete"]
    assert (
        s["member_count"] == 1
    )  # whoever starts a space is in it and looks after it, the team too
    # anyone can join straight away
    other = bearer(await signup(client, 2))
    j = await client.post(f"/v1/spaces/{s['id']}/join", headers=other)
    assert j.json()["status"] == "open"
    # and the team can make many without hitting the limit on waiting ones
    for n in range(4):
        r = await client.post(
            "/v1/spaces",
            headers=team,
            json={"title": f"Space {n} here", "about": ABOUT, "colour": "#FFF1C7"},
        )
        assert r.status_code == 201


async def test_the_team_can_delete_any_space_with_everything_in_it(
    client: httpx.AsyncClient, team: dict[str, str], seeded: None
) -> None:
    someone = bearer(await signup(client, 2))
    slug = "night-owls"
    await client.post(f"/v1/spaces/{slug}/join", headers=someone, json={"agree_rules": True})
    r = await client.post(
        "/v1/posts", headers=someone, json={"space_id": slug, "kind": "words", "text": "Tea first."}
    )
    assert r.status_code == 201, r.text
    # its members cannot delete it, nor can anyone else edit it
    assert (await client.delete(f"/v1/spaces/{slug}", headers=someone)).status_code == 403
    assert (
        await client.patch(f"/v1/spaces/{slug}", headers=someone, json={"about": ABOUT})
    ).status_code == 403
    assert (await client.delete(f"/v1/spaces/{slug}", headers=team)).status_code == 204
    assert all(s["id"] != slug for s in (await client.get("/v1/admin/spaces", headers=team)).json())
    assert (await client.get("/v1/feed", headers=someone)).json() == []


async def test_keepers_look_after_a_space(client: httpx.AsyncClient, team: dict[str, str]) -> None:
    await client.post(
        "/v1/spaces",
        headers=team,
        json={"title": "Quiet readers", "about": ABOUT, "colour": "#FFF1C7"},
    )
    slug = (await space(client, team, "quiet"))["id"]
    keeper_data = await signup(client, 2)
    keeper = bearer(keeper_data)
    handle = keeper_data["user"]["handle"]
    assert (
        await client.patch(f"/v1/spaces/{slug}", headers=keeper, json={"about": ABOUT + " Yes."})
    ).status_code == 403

    r = await client.post(
        f"/v1/admin/spaces/{slug}/keepers", headers=team, json={"handle": f"@{handle.upper()}"}
    )
    assert r.status_code == 204
    s = await space(client, team, "quiet")
    assert {"name": keeper_data["user"]["display_name"], "handle": f"@{handle}"} in s["keepers"]
    assert len(s["keepers"]) == 2  # the team member who started it, and the new keeper
    assert s["member_count"] == 2  # a keeper is in the space they look after

    # they can edit it, but not delete it
    mine = (await client.get("/v1/spaces?joined=true", headers=keeper)).json()
    assert mine[0]["can_edit"] and not mine[0]["can_delete"]
    assert (
        await client.patch(f"/v1/spaces/{slug}", headers=keeper, json={"about": ABOUT + " Yes."})
    ).status_code == 204
    assert (await client.delete(f"/v1/spaces/{slug}", headers=keeper)).status_code == 403
    # keepers can't use the team's tools, but can ask another member to look after it with them
    r = await client.post(
        f"/v1/admin/spaces/{slug}/keepers", headers=keeper, json={"handle": handle}
    )
    assert r.status_code == 404
    third_data = await signup(client, 3)
    third = third_data["user"]["handle"]
    r = await client.post(f"/v1/spaces/{slug}/keepers", headers=keeper, json={"handle": third})
    assert r.json()["error"]["code"] == "not_member"  # only someone already in the space
    await client.post(f"/v1/spaces/{slug}/join", headers=bearer(third_data))
    r = await client.post(f"/v1/spaces/{slug}/keepers", headers=keeper, json={"handle": third})
    assert r.status_code == 204
    assert len((await space(client, team, "quiet"))["keepers"]) == 3
    # and can step down, or take another keeper off, but not the one who started it
    assert (
        await client.delete(f"/v1/spaces/{slug}/keepers/{third}", headers=keeper)
    ).status_code == 204
    starter = (await client.get("/v1/me", headers=team)).json()["handle"]
    r = await client.delete(f"/v1/spaces/{slug}/keepers/{starter}", headers=keeper)
    assert r.json()["error"]["code"] == "starter_keeper"

    assert (
        await client.delete(f"/v1/admin/spaces/{slug}/keepers/{handle}", headers=team)
    ).status_code == 204
    assert (
        await client.patch(f"/v1/spaces/{slug}", headers=keeper, json={"about": ABOUT})
    ).status_code == 403
    assert len((await space(client, team, "quiet"))["keepers"]) == 1  # the starter
    r = await client.post(
        f"/v1/admin/spaces/{slug}/keepers", headers=team, json={"handle": "nobody_here"}
    )
    assert r.status_code == 404


async def test_up_to_six_photos_on_a_space(
    client: httpx.AsyncClient, team: dict[str, str], storage: LocalStorage
) -> None:
    ids = [(await upload(client, team, make_image()))["id"] for _ in range(7)]
    too_many = await client.post(
        "/v1/spaces",
        headers=team,
        json={"title": "Quiet readers", "about": ABOUT, "colour": "#FFF1C7", "photos": ids},
    )
    assert too_many.status_code == 422
    r = await client.post(
        "/v1/spaces",
        headers=team,
        json={"title": "Quiet readers", "about": ABOUT, "colour": "#FFF1C7", "photos": ids[:3]},
    )
    slug = r.json()["id"]
    s = await space(client, team, "quiet")
    assert [p["id"] for p in s["photos"]] == ids[:3] and s["cover"] is None

    # reorder, drop one, add two: exactly what was sent, in that order; the dropped photo is gone
    new = [ids[2], ids[0], ids[3], ids[4]]
    assert (
        await client.patch(f"/v1/spaces/{slug}", headers=team, json={"photos": new})
    ).status_code == 204
    assert [p["id"] for p in (await space(client, team, "quiet"))["photos"]] == new
    assert (await client.get(f"/v1/media/{ids[1]}", headers=team)).status_code == 404

    # someone else's upload can't be slipped in
    other = bearer(await signup(client, 2))
    theirs = (await upload(client, other, make_image()))["id"]
    r = await client.patch(f"/v1/spaces/{slug}", headers=team, json={"photos": [*new, theirs]})
    assert r.status_code == 404
    # changing the cover leaves the photos alone
    cover = (await upload(client, team, make_image()))["id"]
    await client.patch(f"/v1/spaces/{slug}", headers=team, json={"cover": cover})
    await client.patch(f"/v1/spaces/{slug}", headers=team, json={"cover": None})
    assert len((await space(client, team, "quiet"))["photos"]) == 4

    # everyone sees them
    found = (await client.get("/v1/spaces/discover?q=quiet", headers=other)).json()[0]
    assert len(found["photos"]) == 4 and not found["can_edit"]


async def test_the_team_is_managed_from_the_app(
    client: httpx.AsyncClient, team: dict[str, str]
) -> None:
    amara_data = await signup(client, 2)
    amara = bearer(amara_data)
    handle = amara_data["user"]["handle"]
    assert (await client.get("/v1/admin/team", headers=amara)).status_code == 404
    r = await client.post("/v1/admin/team", headers=amara, json={"handle": handle})
    assert r.status_code == 404  # nobody puts themselves on it

    members = (await client.get("/v1/admin/team", headers=team)).json()
    assert [m["you"] for m in members] == [True]
    assert (
        await client.post("/v1/admin/team", headers=team, json={"handle": "nobody_here"})
    ).status_code == 404
    assert (
        await client.post("/v1/admin/team", headers=team, json={"handle": f"@{handle}"})
    ).status_code == 204
    # it applies at once, with no new sign-in
    assert (await client.get("/v1/admin/spaces", headers=amara)).status_code == 200
    assert (await client.get("/v1/me", headers=amara)).json()["is_staff"] is True
    assert len((await client.get("/v1/admin/team", headers=team)).json()) == 2

    # the first member steps down; Amara is the last one now and cannot leave
    me = (await client.get("/v1/me", headers=team)).json()["handle"]
    assert (await client.delete(f"/v1/admin/team/{me}", headers=team)).status_code == 204
    assert (await client.get("/v1/admin/spaces", headers=team)).status_code == 404
    r = await client.delete(f"/v1/admin/team/{handle}", headers=amara)
    assert r.status_code == 409 and r.json()["error"]["code"] == "last_on_team"
