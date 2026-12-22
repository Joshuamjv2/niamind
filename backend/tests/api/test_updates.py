"""Updates under the bell: a few calm things, a dot until you look, never likes or comments."""

import httpx
import pytest

from tests.api.test_circle import friends
from tests.api.test_circle import person as someone
from tests.api.test_safety import make_keeper, post, report, staff

pytestmark = pytest.mark.usefixtures("seeded")


async def kinds(client: httpx.AsyncClient, h: dict[str, str]) -> list[str]:
    return [u["kind"] for u in (await client.get("/v1/updates", headers=h)).json()["items"]]


async def test_requests_and_letters_and_the_dot(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    assert (await client.get("/v1/updates/new", headers=b[0])).json() == {"new": False}
    await friends(client, a, b)  # a asks, b accepts
    assert await kinds(client, b[0]) == ["friend_request"]
    assert (await client.get("/v1/updates/new", headers=b[0])).json() == {"new": True}
    first = (await client.get("/v1/updates", headers=b[0])).json()["items"][0]
    assert first["data"]["who"] and first["new"] is True

    assert (await client.post("/v1/updates/seen", headers=b[0])).status_code == 204
    assert (await client.get("/v1/updates/new", headers=b[0])).json() == {"new": False}
    assert (await client.get("/v1/updates", headers=b[0])).json()["items"][0]["new"] is False

    r = await client.post("/v1/letters", headers=a[0], json={"to": b[1], "body": "Hello you."})
    assert r.status_code in (200, 201)
    # still on its way: she isn't told a thing
    assert await kinds(client, b[0]) == ["friend_request"]
    assert (await client.get("/v1/updates/new", headers=b[0])).json() == {"new": False}
    assert (await client.post("/v1/dev/letters/deliver", headers=b[0])).status_code == 200
    assert await kinds(client, b[0]) == ["letter", "friend_request"]
    assert (await client.get("/v1/updates/new", headers=b[0])).json() == {"new": True}

    # comments and hearts never show up here
    pid = await post(client, b[0])
    await client.post(f"/v1/posts/{pid}/comments", headers=a[0], json={"text": "hm"})
    await client.put(f"/v1/posts/{pid}/heart", headers=a[0])
    assert await kinds(client, b[0]) == ["letter", "friend_request"]


async def test_removed_let_back_report_and_put_back(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    k = await someone(client, 3, "night-owls")
    await make_keeper(k)
    pid = await post(client, a[0], "fine really")
    await report(client, b[0], "post", pid)
    team = await staff(client, 9)
    await client.post(f"/v1/admin/reports/post/{pid}/remove", headers=team)
    assert await kinds(client, b[0]) == ["report_handled"]
    await client.post(f"/v1/admin/reports/post/{pid}/put-back", headers=team)
    assert await kinds(client, a[0]) == ["post_back"]

    await client.post(f"/v1/spaces/night-owls/members/{a[1]}/remove", headers=k[0], json={})
    await client.post("/v1/spaces/night-owls/appeal", headers=a[0], json={})
    await client.post(f"/v1/spaces/night-owls/asking/{a[1]}/yes", headers=k[0])
    assert await kinds(client, a[0]) == ["let_back", "removed", "post_back"]
    removed = (await client.get("/v1/updates", headers=a[0])).json()["items"][1]
    assert removed["data"] == {"space": "night-owls", "title": "Night owls"}  # never who


async def test_the_writer_hears_when_the_letter_lands(client: httpx.AsyncClient) -> None:
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import update

    from app.db import SessionLocal
    from app.modules.updates.models import Update, UpdatesSeen

    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    c = await someone(client, 3, "night-owls")
    await friends(client, a, b)
    await friends(client, a, c)
    await client.post("/v1/letters", headers=a[0], json={"to": b[1], "body": "Hello you."})
    await client.post("/v1/letters", headers=a[0], json={"to": c[1], "body": "Hi there."})
    await client.post("/v1/updates/seen", headers=a[0])
    # on its way: nothing yet, and no dot
    assert "letter_arrived" not in await kinds(client, a[0])
    assert (await client.get("/v1/updates/new", headers=a[0])).json() == {"new": False}

    # c blocks a before it lands: that letter never arrives, so neither does its update
    assert (await client.put(f"/v1/people/{a[1]}/block", headers=c[0])).status_code == 204

    async with SessionLocal() as db:
        await db.execute(
            update(Update)
            .where(Update.kind == "letter_arrived")
            .values(created_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        # a looked a while before it landed
        await db.execute(
            update(UpdatesSeen).values(seen_at=datetime.now(UTC) - timedelta(minutes=5))
        )
        await db.commit()
    items = (await client.get("/v1/updates", headers=a[0])).json()["items"]
    landed = [u for u in items if u["kind"] == "letter_arrived"]
    assert len(landed) == 1 and landed[0]["data"]["who"] and landed[0]["new"] is True
    assert (await client.get("/v1/updates/new", headers=a[0])).json() == {"new": True}
