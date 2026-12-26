"""The team's copies of what was reported: there after it's deleted, gone 30 days after they decide."""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select, update

from app.db import SessionLocal
from app.modules.media.storage import LocalStorage
from app.modules.safety import copies
from app.modules.safety.models import Report
from app.modules.safety.removal import delete_account
from app.modules.spaces.models import SpaceKeeper
from app.modules.spaces.service import get_by_slug
from tests.api.test_emojis import make
from tests.api.test_media import upload
from tests.api.test_rooms import WEBM, open_room, person
from tests.api.test_safety import post, report, staff
from tests.helpers import make_image

pytestmark = pytest.mark.usefixtures("seeded")
Headers = dict[str, str]


def files(storage: LocalStorage) -> int:
    return len(list((storage.root / "public" / "reported").rglob("*.*")))


async def said_aloud(client: httpx.AsyncClient, h: Headers) -> str:
    r = await client.post(
        "/v1/me/room/voice?secs=5",
        headers={**h, "content-type": "audio/webm;codecs=opus"},
        content=WEBM,
    )
    assert r.status_code == 201, r.text
    rid = (await client.get("/v1/me/room", headers=h)).json()
    room = rid["id"] if "id" in rid else rid["room_id"]
    view = (await client.get(f"/v1/rooms/{room}", headers=h)).json()
    mid: str = view["messages"][-1]["id"]
    return mid


async def test_kept_past_the_room_and_gone_after_thirty_days(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    host, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    c, team = await person(client, 3, "night-owls"), await staff(client, 4)
    rid = await open_room(client, host)
    mid = await said_aloud(client, host)
    for h in (b, c):
        await client.post(f"/v1/rooms/{rid}/join", headers=h)
        assert (await report(client, h, "message", mid)).status_code == 204
    assert (await report(client, b, "message", mid)).status_code == 204  # twice
    assert files(storage) == 1

    await client.post(f"/v1/admin/reports/message/{mid}/remove", headers=team)  # the room's is gone
    [g] = (await client.get("/v1/admin/reports/handled", headers=team)).json()
    assert g["voice"]["secs"] == 5
    path = g["voice"]["url"].split("://")[-1].split("/", 1)[1]
    assert (await client.get(f"/{path}")).status_code == 200

    async with SessionLocal() as db:
        assert await copies.sweep(db) == 0
        old = datetime.now(UTC) - timedelta(days=31)
        await db.execute(update(Report).values(handled_at=old))
        await db.commit()
        assert await copies.sweep(db) == 1 and await copies.sweep(db) == 0
    assert files(storage) == 0
    [g] = (await client.get("/v1/admin/reports/handled", headers=team)).json()
    assert g["voice"] is None


async def test_open_ones_wait_and_words_have_none(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    host, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    team = await staff(client, 4)
    rid = await open_room(client, host)
    mid = await said_aloud(client, host)
    await client.post(f"/v1/rooms/{rid}/join", headers=b)
    await report(client, b, "message", mid)
    await report(client, b, "post", await post(client, host))
    async with SessionLocal() as db:
        await db.execute(update(Report).values(created_at=datetime.now(UTC) - timedelta(days=90)))
        await db.commit()
        assert await copies.sweep(db) == 0
    found = (await client.get("/v1/admin/reports", headers=team)).json()
    assert {g["kind"]: bool(g["voice"]) for g in found} == {"message": True, "post": False}

    # the person who reported it deletes their account: the report stays, without their name
    async with SessionLocal() as db:
        who = await db.scalar(select(Report.reporter_id).limit(1))
        assert who is not None
        await delete_account(db, who)
    found = (await client.get("/v1/admin/reports", headers=team)).json()
    assert {g["kind"]: (g["count"], g["reporters"]) for g in found} == {
        "message": (1, []),
        "post": (1, []),
    }
    r = await client.post(f"/v1/admin/reports/message/{mid}/keep", headers=team)
    assert r.status_code == 204


async def keeper_of(client: httpx.AsyncClient, n: int) -> Headers:
    h = await person(client, n, "night-owls")
    me = (await client.get("/v1/me", headers=h)).json()["id"]
    async with SessionLocal() as db:
        space = await get_by_slug(db, "night-owls")
        db.add(SpaceKeeper(space_id=space.id, user_id=uuid.UUID(me)))
        await db.commit()
    return h


async def photo_post(client: httpx.AsyncClient, h: Headers) -> str:
    photo = await upload(client, h, make_image(size=(900, 700)))
    body = {"space_id": "night-owls", "kind": "words", "text": "", "photos": [photo["id"]]}
    r = await client.post("/v1/posts", headers=h, json=body)
    assert r.status_code == 201, r.text
    pid: str = r.json()["id"]
    return pid


async def opens(client: httpx.AsyncClient, url: str) -> int:
    return (await client.get("/media/" + url.split("/media/", 1)[1])).status_code


async def test_a_photo_they_deleted_can_still_be_looked_at(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    keeper, team = await keeper_of(client, 3), await staff(client, 4)
    pid = await photo_post(client, a)
    await report(client, b, "post", pid)
    [g] = (await client.get("/v1/spaces/night-owls/reports", headers=keeper)).json()
    assert len(g["pictures"]) == 1 and not g["gone"]

    assert (await client.delete(f"/v1/me/posts/{pid}", headers=a)).status_code == 204
    [g] = (await client.get("/v1/admin/reports", headers=team)).json()
    assert g["gone"] and g["person"] and g["excerpt"] == "(a photo or recording)"
    [pic] = g["pictures"]
    assert pic["width"] > 0 and await opens(client, pic["url"]) == 200
    [k] = (await client.get("/v1/spaces/night-owls/reports", headers=keeper)).json()
    assert k["gone"] and k["pictures"] == []  # deleted: only the team

    wipe = f"/v1/admin/reports/post/{pid}/wipe"
    assert (await client.post(wipe, headers=b)).status_code == 404  # not on the team
    assert (await client.post(wipe, headers=team)).status_code == 204
    assert await opens(client, pic["url"]) == 404 and files(storage) == 0
    [g] = (await client.get("/v1/admin/reports/handled", headers=team)).json()
    assert g["status"] == "removed" and g["undo"] is None and g["pictures"] == []


async def test_deleting_for_good_what_was_only_taken_down(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    team = await staff(client, 4)
    pid = await photo_post(client, a)
    await report(client, b, "post", pid)
    await client.post(f"/v1/admin/reports/post/{pid}/remove", headers=team)
    [g] = (await client.get("/v1/admin/reports/handled", headers=team)).json()
    assert g["undo"] == "put_back" and g["pictures"]
    r = await client.post(f"/v1/admin/reports/post/{pid}/wipe", headers=team)
    assert r.status_code == 204
    [g] = (await client.get("/v1/admin/reports/handled", headers=team)).json()
    assert g["undo"] is None and g["pictures"] == []
    assert not [p for p in storage.root.rglob("*") if p.is_file()]  # the put-away ones too
    r = await client.post(f"/v1/admin/reports/post/{uuid.uuid4()}/wipe", headers=team)
    assert r.status_code == 404


async def test_an_emoji_its_maker_deleted(client: httpx.AsyncClient, storage: LocalStorage) -> None:
    a, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    team = await staff(client, 4)
    e = await make(client, a)
    await report(client, b, "emoji", e["id"])
    await client.delete(f"/v1/emojis/{e['code']}", headers=a)
    [g] = (await client.get("/v1/admin/reports", headers=team)).json()
    assert g["gone"] and await opens(client, g["pictures"][0]["url"]) == 200


async def test_seems_under_18_is_for_the_team(client: httpx.AsyncClient) -> None:
    a, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    keeper, team = await keeper_of(client, 3), await staff(client, 4)
    pid = await post(client, a)
    assert (await report(client, b, "post", pid, "underage")).status_code == 204
    [g] = (await client.get("/v1/admin/reports", headers=team)).json()
    assert g["reasons"] == ["Seems under 18"]
    assert (await client.get("/v1/spaces/night-owls/reports", headers=keeper)).json() == []
    await report(client, keeper, "post", pid, "spam")
    [g] = (await client.get("/v1/spaces/night-owls/reports", headers=keeper)).json()
    assert g["reasons"] == ["Spam or selling"]
