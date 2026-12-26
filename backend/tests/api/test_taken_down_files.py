"""What the team takes down stops opening by its direct address at once, and comes back if it is put back."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from app.db import SessionLocal
from app.modules.media.storage import LocalStorage
from app.modules.posts import files
from app.modules.posts.models import Post
from app.modules.safety import copies
from app.modules.safety.models import Report
from app.modules.safety.service import sweep_removed
from tests.api.test_media import upload as add_photo
from tests.api.test_rooms import WEBM, open_room, person
from tests.api.test_safety import report, staff
from tests.api.test_voice import upload as add_voice
from tests.helpers import make_image

pytestmark = pytest.mark.usefixtures("seeded")


async def opens(client: httpx.AsyncClient, urls: list[str]) -> set[int]:
    return {(await client.get("/media/" + u.split("/media/", 1)[1])).status_code for u in urls}


async def post_with_files(client: httpx.AsyncClient, h: dict[str, str]) -> tuple[str, list[str]]:
    photo = await add_photo(client, h, make_image(size=(900, 700)))
    ref = (await add_voice(client, h)).json()["ref"]
    r = await client.post(
        "/v1/posts",
        headers=h,
        json={
            "space_id": "night-owls",
            "kind": "voice",
            "voice": {"ref": ref, "secs": 5},
            "photos": [photo["id"]],
        },
    )
    assert r.status_code == 201, r.text
    body: dict[str, Any] = (await client.get(f"/v1/posts/{r.json()['id']}", headers=h)).json()
    urls = [body["voice"]["url"]]
    for v in body["photos"][0]["variants"]:
        urls += [v[k] for k in ("url", "avif_url") if v.get(k)]
    assert len(urls) >= 3
    return body["id"], urls


async def test_direct_links_stop_and_come_back(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    team = await staff(client, 9)
    pid, urls = await post_with_files(client, a)
    assert await opens(client, urls) == {200}
    await report(client, b, "post", pid)
    await client.post(f"/v1/admin/reports/post/{pid}/remove", headers=team)
    assert await opens(client, urls) == {404}

    await client.post(f"/v1/admin/reports/post/{pid}/put-back", headers=team)
    assert await opens(client, urls) == {200}
    assert (await client.get(f"/v1/posts/{pid}", headers=a)).status_code == 200


async def test_storage_trouble_is_retried_and_after_30_days_nothing_is_left(
    client: httpx.AsyncClient, storage: LocalStorage, monkeypatch: pytest.MonkeyPatch
) -> None:
    a, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    team = await staff(client, 9)
    pid, urls = await post_with_files(client, a)
    await report(client, b, "post", pid)

    async def broken(keys: list[str]) -> None:
        raise OSError("storage is away")

    with monkeypatch.context() as m:
        m.setattr(storage, "put_away", broken)
        r = await client.post(f"/v1/admin/reports/post/{pid}/remove", headers=team)
        assert r.status_code == 204  # taken down all the same
    assert await opens(client, urls) == {200}
    async with SessionLocal() as db:
        assert await files.sweep(db) == 1
        assert await files.sweep(db) == 0
    assert await opens(client, urls) == {404}
    assert any((storage.root / "incoming" / "removed").rglob("*.webp"))

    async with SessionLocal() as db:
        await db.execute(
            update(Post)
            .where(Post.id == uuid.UUID(pid))
            .values(removed_at=datetime.now(UTC) - timedelta(days=31))
        )
        await db.execute(update(Report).values(handled_at=datetime.now(UTC) - timedelta(days=31)))
        await db.commit()
        await sweep_removed(db)
        assert await copies.sweep(db) == 2  # the team's own copies: the recording and the photo
    assert not [p for p in storage.root.rglob("*") if p.is_file()]


async def test_a_removed_room_recording_is_deleted(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    team = await staff(client, 9)
    room = await open_room(client, a)
    await client.post(f"/v1/rooms/{room}/join", headers=b)
    said = await client.post(
        "/v1/me/room/voice?secs=3", headers={**a, "content-type": "audio/webm"}, content=WEBM
    )
    assert said.status_code == 201, said.text
    assert [p for p in (storage.root / "public").rglob("*") if p.is_file()]
    await report(client, b, "message", said.json()["id"])
    r = await client.post(f"/v1/admin/reports/message/{said.json()['id']}/remove", headers=team)
    assert r.status_code == 204
    left = [p for p in (storage.root / "public").rglob("*") if p.is_file()]
    assert [p.parent.name for p in left] == ["reported"]  # only the team's copy, for 30 days
