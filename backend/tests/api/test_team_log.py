"""What the team did: every action leaves a line, never with what someone wrote, and nothing can change it."""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from app.db import SessionLocal
from app.modules.teamlog import service
from app.modules.teamlog.models import TeamAction
from tests.api.test_team import ABOUT, make_staff
from tests.helpers import bearer, signup

L = "/v1/admin/log"


@pytest.fixture
async def team(client: httpx.AsyncClient) -> dict[str, str]:
    data = await signup(client, 1)
    await make_staff(data)
    return bearer(data)


async def log(client: httpx.AsyncClient, h: dict[str, str]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = (await client.get(L, headers=h)).json()["actions"]
    return out


async def did(client: httpx.AsyncClient, h: dict[str, str]) -> list[str]:
    return [a["did"] for a in await log(client, h)]


async def test_reports_people_limits_and_the_team(
    client: httpx.AsyncClient, team: dict[str, str]
) -> None:
    r = await client.post(
        "/v1/spaces",
        headers=team,
        json={"title": "Night owls", "about": ABOUT, "colour": "#FFF1C7"},
    )
    slug = r.json()["id"]
    kito = await signup(client, 2)
    ruth = await signup(client, 3)
    k, name = bearer(kito), kito["user"]["display_name"]
    for h in (k, bearer(ruth)):
        assert (await client.post(f"/v1/spaces/{slug}/join", headers=h, json={})).status_code == 200
    post = (
        await client.post(
            "/v1/posts",
            headers=k,
            json={"space_id": slug, "kind": "words", "text": "something awful"},
        )
    ).json()["id"]
    r = await client.post(
        "/v1/reports", headers=bearer(ruth), json={"kind": "post", "id": post, "reason": "unkind"}
    )
    assert r.status_code == 204, r.text
    R = f"/v1/admin/reports/post/{post}"
    assert (await client.post(f"{R}/remove", headers=team)).status_code == 204
    assert (await client.post(f"{R}/put-back", headers=team)).status_code == 204
    assert (await client.post(f"{R}/remove", headers=team)).status_code == 404  # leaves no line
    top = await log(client, team)
    assert [a["did"] for a in top[:2]] == [
        f"put back a post by {name}",
        f"removed a post by {name}",
    ]
    assert top[0]["place"] == "Night owls"
    assert "awful" not in str(top)

    now = {
        x["key"]: x["value"] for x in (await client.get("/v1/admin/limits", headers=team)).json()
    }
    new = {"per_post": now["per_post"] - 1, "space_photos": now["space_photos"]}
    await client.put("/v1/admin/limits", headers=team, json={"values": new})
    handle = kito["user"]["handle"]
    await client.post("/v1/admin/team", headers=team, json={"handle": handle})
    await client.delete(f"/v1/admin/team/{handle}", headers=team)
    await client.post(f"/v1/admin/spaces/{slug}/keepers", headers=team, json={"handle": handle})
    await client.post(f"/v1/admin/spaces/{slug}/keepers", headers=team, json={"handle": handle})
    lines = await did(client, team)
    assert lines[:4] == [
        f"put {name} in charge of a space",
        f"took {name} off the team",
        f"added {name} to the team",
        f"changed photos in one post from {now['per_post']} to {now['per_post'] - 1}",
    ]

    await client.delete(f"/v1/spaces/{slug}", headers=team)
    assert (await client.delete(f"/v1/admin/people/{handle}", headers=team)).status_code == 204
    lines = await did(client, team)
    assert lines[:2] == [f"deleted the account @{handle}", "deleted the space Night owls"]
    assert "removed a post by someone who left" in lines  # no name outlives the account


async def test_topics_and_looking_after_ones_own_space(
    client: httpx.AsyncClient, team: dict[str, str]
) -> None:
    slug = (await client.post("/v1/admin/topics", headers=team, json={"name": "Tea"})).json()["id"]
    await client.patch(f"/v1/admin/topics/{slug}", headers=team, json={"position": 3})
    await client.patch(f"/v1/admin/topics/{slug}", headers=team, json={"name": "Hot tea"})
    await client.patch(f"/v1/admin/topics/{slug}", headers=team, json={"hidden": True})
    r = await client.post(
        "/v1/spaces", headers=team, json={"title": "Mine", "about": ABOUT, "colour": "#FFF1C7"}
    )
    mine = await client.patch(
        f"/v1/spaces/{r.json()['id']}", headers=team, json={"about": ABOUT + "!"}
    )
    assert mine.status_code == 204
    assert await did(client, team) == [
        "hid the topic Hot tea",
        "renamed the topic Tea to Hot tea",
        "added the topic Tea",
    ]


async def test_it_comes_in_pages_and_is_kept_a_year(
    client: httpx.AsyncClient, team: dict[str, str]
) -> None:
    async with SessionLocal() as db:
        for n in range(service.PAGE + 5):
            service.note(db, None, f"did {n}")
            await db.flush()
        await db.commit()
    first = (await client.get(L, headers=team)).json()
    assert len(first["actions"]) == service.PAGE and first["more"] is True
    rest = (await client.get(L, headers=team, params={"before": first["actions"][-1]["id"]})).json()
    assert [a["did"] for a in rest["actions"]] == [f"did {n}" for n in (4, 3, 2, 1, 0)]
    assert rest["more"] is False
    for m in (client.delete, client.post):
        assert (await m(f"{L}/{first['actions'][0]['id']}", headers=team)).status_code == 404
    async with SessionLocal() as db:
        await db.execute(update(TeamAction).values(at=datetime.now(UTC) - timedelta(days=366)))
        await db.commit()
        assert await service.sweep(db) == service.PAGE + 5
