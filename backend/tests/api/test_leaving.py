"""Deleting your own account: unseen at once, seven days to change your mind, then gone."""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import func, select, update

from app.db import SessionLocal
from app.mailer import ConsoleMailer
from app.modules.accounts.models import User
from app.modules.safety.leaving import sweep_left
from app.modules.spaces.models import Space, SpaceKeeper
from app.modules.updates.models import Update
from tests.api.test_circle import arrive_now, friends, letter, person
from tests.api.test_posts import post
from tests.api.test_rooms import open_room, porch_id
from tests.helpers import PASSWORD, signup

pytestmark = pytest.mark.usefixtures("seeded")
Who = tuple[dict[str, str], str]
NAME = "Nalubega Zawedde"


async def leave(client: httpx.AsyncClient, who: Who, password: str = PASSWORD) -> httpx.Response:
    return await client.post("/v1/me/delete", headers=who[0], json={"password": password})


async def sign_in(client: httpx.AsyncClient, n: int, **more: bool) -> httpx.Response:
    body = {"email": f"person{n}@example.com", "password": PASSWORD, **more}
    return await client.post("/v1/auth/login", json=body)


async def a_life(client: httpx.AsyncClient) -> tuple[Who, Who, dict[str, str]]:
    """Someone with a friend, who has left something everywhere a friend could look."""
    her, sam = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    await client.patch("/v1/me/profile", headers=her[0], json={"display_name": NAME})
    await friends(client, her, sam)
    ids = {"hers": await post(client, her[0], text="Umbrella weather again.")}
    ids["his"] = await post(client, sam[0], text="Anyone awake?")
    for text, h in (("I am", her[0]), ("So am I", sam[0])):
        url = f"/v1/posts/{ids['his']}/comments"
        assert (await client.post(url, headers=h, json={"text": text})).status_code == 201
    assert (await client.put(f"/v1/posts/{ids['his']}/heart", headers=her[0])).status_code < 300
    await client.put(f"/v1/posts/{ids['hers']}/keep", headers=sam[0])
    send = {"to": [sam[1]], "line": "thought"}
    r = await client.post(f"/v1/posts/{ids['hers']}/send", headers=her[0], json=send)
    assert r.status_code == 204
    for a, b in ((her, sam), (sam, her)):
        assert (
            await client.post("/v1/letters", headers=a[0], json=letter(b[1]))
        ).status_code == 201
    await arrive_now()
    porch = await porch_id(client, her[0])
    ids["room"] = await open_room(client, her[0], title="Tea at mine")
    async with SessionLocal() as db:
        space = await db.scalar(select(Space).where(Space.slug == "night-owls"))
        assert space
        db.add(SpaceKeeper(space_id=space.id, user_id=uuid.UUID(her[1])))
        await db.commit()
    assert porch
    return her, sam, ids


def looks(her: Who, ids: dict[str, str]) -> list[str]:
    return [
        "/v1/feed",
        "/v1/feed?space=night-owls",
        "/v1/me/kept",
        "/v1/me/posts",
        "/v1/me/sent",
        f"/v1/posts/{ids['hers']}",
        f"/v1/posts/{ids['his']}",
        f"/v1/posts/{ids['his']}/comments",
        "/v1/posts/search?q=umbrella",
        f"/v1/people/{her[1]}",
        f"/v1/people/{her[1]}/posts",
        f"/v1/people/{her[1]}/album",
        "/v1/people?q=quiet_fox1",
        "/v1/people?q=nalubega",
        "/v1/people/close",
        "/v1/circle",
        "/v1/letters",
        "/v1/rooms",
        f"/v1/rooms/{ids['room']}",
        "/v1/spaces",
        "/v1/spaces/night-owls",
        "/v1/spaces/night-owls/friends",
        "/v1/spaces/for-you",
        "/v1/updates",
        "/v1/emojis",
    ]


async def seen_in(client: httpx.AsyncClient, who: Who, her: Who, ids: dict[str, str]) -> set[str]:
    found = set()
    for url in looks(her, ids):
        r = await client.get(url, headers=who[0])
        assert r.status_code in (200, 403, 404), (url, r.text)
        if any(x in r.text for x in (NAME, "quiet_fox1", her[1], "Umbrella")):
            found.add(url)
    return found


async def test_nobody_sees_you_from_the_moment_you_ask(client: httpx.AsyncClient) -> None:
    her, sam, ids = await a_life(client)
    before = await seen_in(client, sam, her, ids)
    assert len(before) >= 16, before  # she really was everywhere
    r = await leave(client, her)
    assert r.status_code == 200
    days = datetime.fromisoformat(r.json()["goes_at"]) - datetime.now(UTC)
    assert timedelta(days=6, hours=23) < days <= timedelta(days=7)

    assert await seen_in(client, sam, her, ids) == set()
    # what she took part in still reads
    r = await client.get(f"/v1/posts/{ids['his']}/comments", headers=sam[0])
    assert "So am I" in r.text and "I am" not in r.text.replace("So am I", "")
    # her page outside is down, and nobody can write to her or ask her anything
    assert (await client.get(f"/posts/{ids['hers']}")).status_code in (404, 410)
    r = await client.post("/v1/letters", headers=sam[0], json=letter(her[1]))
    assert r.status_code in (403, 404)
    r = await client.post("/v1/circle/requests", headers=sam[0], json={"to": her[1]})
    assert r.status_code in (403, 404)


async def test_you_are_signed_out_and_can_come_back(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    her, sam, ids = await a_life(client)
    before = await seen_in(client, sam, her, ids)
    assert (await leave(client, her, "not my password")).status_code == 401
    assert (await client.get("/v1/me", headers=her[0])).status_code == 200  # nothing happened
    mailer.outbox.clear()
    goes = (await leave(client, her)).json()["goes_at"]
    (mail,) = mailer.outbox
    assert mail.to == "person1@example.com" and "Until then" in mail.body
    assert (await client.get("/v1/me", headers=her[0])).status_code == 401

    r = await sign_in(client, 1)
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "account_pending_deletion"
    assert r.json()["error"]["details"]["goes_at"] == goes.replace("Z", "+00:00")
    r = await sign_in(client, 1, keep=True)
    assert r.status_code == 200
    # everything is back, but for the room she was hosting
    after = await seen_in(client, sam, her, ids)
    assert before - after == {f"/v1/rooms/{ids['room']}", "/v1/rooms"}
    async with SessionLocal() as db:
        await db.execute(update(User).values(created_at=func.now() - timedelta(days=99)))
        await db.commit()
        assert await sweep_left(db) == 0


async def test_after_seven_days_it_is_gone(client: httpx.AsyncClient) -> None:
    her, sam, ids = await a_life(client)
    await leave(client, her)
    async with SessionLocal() as db:
        assert await sweep_left(db) == 0  # not yet
        week = func.now() - timedelta(days=7, minutes=1)
        # suspended meanwhile: it still goes, because she asked
        hers = update(User).where(User.handle == "quiet_fox1")
        await db.execute(hers.values(deletion_requested_at=week, status="suspended"))
        await db.commit()
        assert await sweep_left(db) == 1
        assert await db.scalar(select(func.count()).where(User.handle == "quiet_fox1")) == 0
        left = [str(d) for d in await db.scalars(select(Update.data))]
        assert not [d for d in left if NAME in d]  # nor her name in anyone's updates
    assert await seen_in(client, sam, her, ids) == set()
    assert (await sign_in(client, 1, keep=True)).status_code == 401
    await signup(client, 1)  # the address and the handle are free again


async def test_what_only_you_look_after(client: httpx.AsyncClient) -> None:
    her, sam, _ = await a_life(client)
    only = [{"id": "night-owls", "title": "Night owls"}]
    assert (await client.get("/v1/me/delete", headers=her[0])).json() == only
    assert (await client.get("/v1/me/delete", headers=sam[0])).json() == []
    r = await client.post(
        "/v1/spaces/night-owls/keepers", headers=her[0], json={"handle": "quiet_fox2"}
    )
    assert r.status_code == 204
    assert (await client.get("/v1/me/delete", headers=her[0])).json() == []


async def test_the_team_comes_off_it_first(client: httpx.AsyncClient) -> None:
    her = await person(client, 1)
    async with SessionLocal() as db:
        await db.execute(update(User).values(is_staff=True))
        await db.commit()
    r = await leave(client, her)
    assert r.status_code == 422 and r.json()["error"]["code"] == "staff"
