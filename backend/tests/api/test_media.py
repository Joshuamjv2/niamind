import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import text

from app.db import SessionLocal, engine
from app.errors import AppError
from app.modules.media import service
from app.modules.media.models import Media
from app.modules.media.storage import LocalStorage
from tests.helpers import bearer, make_image, signup


async def start(
    client: httpx.AsyncClient, auth: dict[str, str], data: bytes, ctype: str = "image/jpeg"
) -> dict[str, Any]:
    r = await client.post(
        "/v1/media/uploads",
        json={"content_type": ctype, "size_bytes": len(data)},
        headers=auth,
    )
    assert r.status_code == 201, r.text
    out: dict[str, Any] = r.json()
    return out


async def put(client: httpx.AsyncClient, target: dict[str, Any], data: bytes) -> httpx.Response:
    return await client.put(target["url"], content=data, headers=target["headers"])


async def upload(
    client: httpx.AsyncClient, auth: dict[str, str], data: bytes, ctype: str = "image/jpeg"
) -> dict[str, Any]:
    """The whole happy path: ask, send the bytes, confirm. Returns the answer of 'complete'."""
    started = await start(client, auth, data, ctype)
    assert (await put(client, started["upload"], data)).status_code == 200
    r = await client.post(f"/v1/media/{started['id']}/complete", json={}, headers=auth)
    assert r.status_code == 202, r.text
    out: dict[str, Any] = r.json()
    return out


@pytest.fixture
async def auth(client: httpx.AsyncClient, storage: LocalStorage) -> dict[str, str]:
    return bearer(await signup(client))


async def test_limits_are_published(client: httpx.AsyncClient, auth: dict[str, str]) -> None:
    r = await client.get("/v1/media/limits", headers=auth)
    assert r.status_code == 200
    body = r.json()
    assert "image/heic" in body["content_types"]
    assert body["max_per_post"] == 4 and body["sizes"] == [320, 800, 1200, 1600]


async def test_photo_goes_from_upload_to_ready(
    client: httpx.AsyncClient, auth: dict[str, str], storage: LocalStorage
) -> None:
    data = make_image(size=(2000, 1500))
    started = await start(client, auth, data)
    assert started["upload"]["method"] == "PUT"
    assert started["upload"]["headers"] == {"Content-Type": "image/jpeg"}
    assert started["max_bytes"] == 10 * 1024 * 1024
    assert (await put(client, started["upload"], data)).status_code == 200
    assert (storage.root / "incoming").rglob("*.jpg")

    done = await client.post(
        f"/v1/media/{started['id']}/complete", json={"alt_text": "  a red wall  "}, headers=auth
    )
    assert done.status_code == 202

    got = (await client.get(f"/v1/media/{started['id']}", headers=auth)).json()
    assert got["status"] == "ready" and got["failure_code"] is None
    assert got["alt_text"] == "a red wall"
    assert [v["width"] for v in got["variants"]] == [320, 800, 1200, 1600]
    assert all(v["avif"].endswith(f"/{v['width']}.avif") for v in got["variants"])
    assert got["placeholder"].startswith("#")
    assert (got["width"], got["height"]) == (1600, 1200)
    url = got["variants"][0]["url"]
    assert url.startswith("https://api.test/media/photos/") and url.endswith("/320.webp")
    # and the address really serves the picture (the development stand-in for the CDN)
    served = await client.get(url.removeprefix("https://api.test"))
    assert served.status_code == 200 and served.headers["content-type"] == "image/webp"
    assert "immutable" in served.headers["cache-control"] and served.content[:4] == b"RIFF"
    avif = await client.get(got["variants"][0]["avif"].removeprefix("https://api.test"))
    assert avif.status_code == 200 and avif.headers["content-type"] == "image/avif"
    assert (await client.get("/media/photos/nope/320.webp")).status_code == 404
    assert (await client.get("/media/..%2F..%2Fetc%2Fpasswd")).status_code in {404, 422}
    # published copies exist, the raw upload is gone
    published = list((storage.root / "public").rglob("*.webp"))
    assert len(published) == 4 and all(p.read_bytes()[:4] == b"RIFF" for p in published)
    assert not list((storage.root / "incoming").rglob("*.jpg"))


async def test_public_address_does_not_reveal_who_or_what(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    me = (await client.get("/v1/me", headers=auth)).json()
    a = await upload(client, auth, make_image())
    b = await upload(client, auth, make_image())
    got_a = (await client.get(f"/v1/media/{a['id']}", headers=auth)).json()
    got_b = (await client.get(f"/v1/media/{b['id']}", headers=auth)).json()
    url_a, url_b = got_a["variants"][0]["url"], got_b["variants"][0]["url"]
    assert url_a.split("/")[-2] != url_b.split("/")[-2]
    assert str(me["id"]) not in url_a and a["id"] not in url_a
    assert len(url_a.split("/")[-2]) >= 20


async def test_asking_to_complete_twice_is_harmless(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    a = await upload(client, auth, make_image())
    again = await client.post(f"/v1/media/{a['id']}/complete", json={}, headers=auth)
    assert again.status_code == 202
    assert again.json()["status"] == "ready"


async def test_a_file_that_is_not_a_photo_fails_cleanly(
    client: httpx.AsyncClient, auth: dict[str, str], storage: LocalStorage
) -> None:
    html = b"<html><script>alert(1)</script></html>"
    a = await upload(client, auth, html, "image/jpeg")  # lying about the type
    got = (await client.get(f"/v1/media/{a['id']}", headers=auth)).json()
    assert got["status"] == "failed" and got["failure_code"] == "not_an_image"
    assert got["variants"] == []
    assert not list((storage.root / "incoming").rglob("*.jpg"))  # raw file removed
    assert not list((storage.root / "public").rglob("*"))


async def test_gif_is_refused_even_with_a_png_label(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    a = await upload(client, auth, make_image("GIF", (50, 50)), "image/png")
    got = (await client.get(f"/v1/media/{a['id']}", headers=auth)).json()
    assert got["failure_code"] == "unsupported_format"


async def test_video_is_reserved_but_not_available(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    r = await client.post(
        "/v1/media/uploads",
        json={"kind": "video", "content_type": "video/mp4", "size_bytes": 1000},
        headers=auth,
    )
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "video_not_supported"


@pytest.mark.parametrize("ctype", ["image/svg+xml", "image/gif", "application/pdf", "text/html"])
async def test_only_photo_types_are_accepted(
    client: httpx.AsyncClient, auth: dict[str, str], ctype: str
) -> None:
    r = await client.post(
        "/v1/media/uploads", json={"content_type": ctype, "size_bytes": 1000}, headers=auth
    )
    assert r.status_code == 422 and r.json()["error"]["code"] == "unsupported_type"


async def test_too_big_is_refused_before_any_upload(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    r = await client.post(
        "/v1/media/uploads",
        json={"content_type": "image/jpeg", "size_bytes": 10 * 1024 * 1024 + 1},
        headers=auth,
    )
    assert r.status_code == 422 and r.json()["error"]["code"] == "file_too_large"
    zero = await client.post(
        "/v1/media/uploads", json={"content_type": "image/jpeg", "size_bytes": 0}, headers=auth
    )
    assert zero.status_code == 422


async def test_needs_sign_in(client: httpx.AsyncClient, storage: LocalStorage) -> None:
    assert (await client.get("/v1/media/limits")).status_code == 401
    r = await client.post("/v1/media/uploads", json={"content_type": "image/jpeg", "size_bytes": 5})
    assert r.status_code == 401
    assert (await client.get(f"/v1/media/{uuid.uuid4()}")).status_code == 401


async def test_nobody_else_can_see_or_delete_my_photo(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    a = await upload(client, auth, make_image())
    other = bearer(await signup(client, 2))
    assert (await client.get(f"/v1/media/{a['id']}", headers=other)).status_code == 404
    assert (await client.delete(f"/v1/media/{a['id']}", headers=other)).status_code == 404
    assert (
        await client.post(f"/v1/media/{a['id']}/complete", json={}, headers=other)
    ).status_code == 404
    assert (await client.get(f"/v1/media/{a['id']}", headers=auth)).status_code == 200


async def test_complete_without_the_file_is_a_clear_error(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    started = await start(client, auth, make_image())
    r = await client.post(f"/v1/media/{started['id']}/complete", json={}, headers=auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "upload_missing"


async def test_file_of_another_size_than_declared_is_dropped(
    client: httpx.AsyncClient, auth: dict[str, str], storage: LocalStorage
) -> None:
    data = make_image()
    started = await start(client, auth, data)
    key = f"incoming/{(await client.get('/v1/me', headers=auth)).json()['id']}/{started['id']}.jpg"
    storage.save_incoming(key, data + b"extra")  # as if the storage service accepted a wrong size
    r = await client.post(f"/v1/media/{started['id']}/complete", json={}, headers=auth)
    assert r.status_code == 422 and r.json()["error"]["code"] == "upload_mismatch"
    assert (await client.get(f"/v1/media/{started['id']}", headers=auth)).status_code == 404
    assert not list((storage.root / "incoming").rglob("*.jpg"))


async def test_local_upload_address_checks_signature_size_and_expiry(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    data = make_image()
    started = await start(client, auth, data)
    target = started["upload"]
    good = target["url"]
    assert (
        await client.put(good, content=data, headers={"Content-Type": "image/png"})
    ).status_code == 403
    assert (
        await client.put(good.replace("sig=", "sig=0"), content=data, headers=target["headers"])
    ).status_code == 403
    assert (await client.put(good, content=data[:-1], headers=target["headers"])).status_code == 422
    assert (
        await client.put(good, content=data + b"x", headers=target["headers"])
    ).status_code == 413
    assert (await client.put(good, content=data, headers=target["headers"])).status_code == 200


async def test_daily_upload_limit(
    client: httpx.AsyncClient, auth: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "media_daily_uploads", 2)
    monkeypatch.setattr(get_settings(), "media_max_pending", 99)
    await start(client, auth, make_image())
    await start(client, auth, make_image())
    r = await client.post(
        "/v1/media/uploads", json={"content_type": "image/jpeg", "size_bytes": 10}, headers=auth
    )
    assert r.status_code == 429 and r.json()["error"]["code"] == "daily_upload_limit"
    other = bearer(await signup(client, 2))  # the limit is per person
    await start(client, other, make_image())


async def test_pending_limit(
    client: httpx.AsyncClient, auth: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "media_max_pending", 2)
    await start(client, auth, make_image())
    await start(client, auth, make_image())
    r = await client.post(
        "/v1/media/uploads", json={"content_type": "image/jpeg", "size_bytes": 10}, headers=auth
    )
    assert r.status_code == 429 and r.json()["error"]["code"] == "too_many_pending"


async def test_deleting_removes_files_and_row(
    client: httpx.AsyncClient, auth: dict[str, str], storage: LocalStorage
) -> None:
    a = await upload(client, auth, make_image())
    assert list((storage.root / "public").rglob("*.webp"))
    assert (await client.delete(f"/v1/media/{a['id']}", headers=auth)).status_code == 204
    assert not list((storage.root / "public").rglob("*.webp"))
    assert (await client.get(f"/v1/media/{a['id']}", headers=auth)).status_code == 404


async def test_photo_in_a_post_cannot_be_deleted_directly(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    a = await upload(client, auth, make_image())
    me = (await client.get("/v1/me", headers=auth)).json()
    async with SessionLocal() as db:
        await service.attach(db, uuid.UUID(me["id"]), [uuid.UUID(a["id"])])
        await db.commit()
    r = await client.delete(f"/v1/media/{a['id']}", headers=auth)
    assert r.status_code == 409 and r.json()["error"]["code"] == "media_in_use"


async def test_attach_rules_for_the_posts_module(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    me = uuid.UUID((await client.get("/v1/me", headers=auth)).json()["id"])
    ready = [uuid.UUID((await upload(client, auth, make_image()))["id"]) for _ in range(2)]
    other = bearer(await signup(client, 2))
    theirs = uuid.UUID((await upload(client, other, make_image()))["id"])
    started = uuid.UUID((await start(client, auth, make_image()))["id"])

    async with SessionLocal() as db:
        with pytest.raises(AppError) as e:
            await service.attach(db, me, [theirs])  # someone else's photo
        assert e.value.code == "not_found"
        with pytest.raises(AppError) as e:
            await service.attach(db, me, [started])  # not ready yet
        assert e.value.code == "media_not_ready"
        with pytest.raises(AppError) as e:
            await service.attach(db, me, [ready[0], ready[0]])  # duplicates
        assert e.value.code == "too_many_photos"
        with pytest.raises(AppError) as e:
            await service.attach(db, me, [uuid.uuid4()] * 1 + ready * 3)  # over the limit
        assert e.value.code == "too_many_photos"

        rows = await service.attach(db, me, [ready[1], ready[0]])
        assert [m.id for m in rows] == [ready[1], ready[0]]  # order kept
        await db.commit()
    async with SessionLocal() as db:
        with pytest.raises(AppError) as e:
            await service.attach(db, me, [ready[0]])  # already used
        assert e.value.code == "media_in_use"


async def test_switched_off_storage_answers_503(
    client: httpx.AsyncClient, auth: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.modules.media import storage as storage_module

    monkeypatch.setattr(storage_module, "_storage", lambda: None)
    r = await client.post(
        "/v1/media/uploads", json={"content_type": "image/jpeg", "size_bytes": 10}, headers=auth
    )
    assert r.status_code == 503 and r.json()["error"]["code"] == "media_unavailable"


# --- housekeeping ----------------------------------------------------------------------------


async def age(media_id: str, **columns: datetime) -> None:
    sets = ", ".join(f"{c} = :{c}" for c in columns)  # column names come from the tests only
    async with engine.begin() as conn:
        stmt = text(f"update media set {sets} where id = :id")  # noqa: S608
        await conn.execute(stmt, {"id": media_id, **columns})


async def test_sweep_removes_abandoned_unused_and_failed_but_keeps_fresh_ones(
    client: httpx.AsyncClient, auth: dict[str, str], storage: LocalStorage
) -> None:
    old = datetime.now(UTC) - timedelta(days=2)
    abandoned = (await start(client, auth, make_image()))["id"]
    unused = (await upload(client, auth, make_image()))["id"]
    failed = (await upload(client, auth, b"nope"))["id"]
    fresh = (await upload(client, auth, make_image()))["id"]
    await age(abandoned, created_at=old)
    await age(unused, ready_at=old)
    await age(failed, updated_at=old)

    async with SessionLocal() as db:
        out = await service.sweep(db, storage)
    assert out["abandoned"] == 1 and out["unused"] == 1 and out["failed"] == 1
    for gone in (abandoned, unused, failed):
        assert (await client.get(f"/v1/media/{gone}", headers=auth)).status_code == 404
    assert (await client.get(f"/v1/media/{fresh}", headers=auth)).status_code == 200
    assert len(list((storage.root / "public").rglob("*.webp"))) == 3  # only the fresh photo is left


async def test_sweep_retries_stuck_photos_and_eventually_gives_up(
    client: httpx.AsyncClient, auth: dict[str, str], storage: LocalStorage
) -> None:
    data = make_image()
    started = await start(client, auth, data)
    await put(client, started["upload"], data)
    mid = started["id"]
    # as if the server stopped right after "complete": status processing, nothing published
    async with engine.begin() as conn:
        await conn.execute(
            text("update media set status='processing', updated_at=:t where id=:id"),
            {"id": mid, "t": datetime.now(UTC) - timedelta(minutes=30)},
        )
    async with SessionLocal() as db:
        out = await service.sweep(db, storage)
    assert out["retried"] == 1
    assert (await client.get(f"/v1/media/{mid}", headers=auth)).json()["status"] == "ready"

    # a photo that keeps failing is abandoned after three attempts
    started = await start(client, auth, data)
    await put(client, started["upload"], data)
    async with engine.begin() as conn:
        await conn.execute(
            text("update media set status='processing', attempts=3, updated_at=:t where id=:id"),
            {"id": started["id"], "t": datetime.now(UTC) - timedelta(minutes=30)},
        )
    async with SessionLocal() as db:
        out = await service.sweep(db, storage)
    assert out["gave_up"] == 1
    got = (await client.get(f"/v1/media/{started['id']}", headers=auth)).json()
    assert got["status"] == "failed" and got["failure_code"] == "processing_failed"


async def test_a_storage_hiccup_leaves_the_photo_to_be_retried(
    client: httpx.AsyncClient,
    auth: dict[str, str],
    storage: LocalStorage,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def boom(*_: Any, **__: Any) -> bytes:
        raise OSError("storage down")

    monkeypatch.setattr(storage, "read_incoming", boom)
    a = await upload(client, auth, make_image())
    got = (await client.get(f"/v1/media/{a['id']}", headers=auth)).json()
    assert got["status"] == "processing"
    async with SessionLocal() as db:
        row = await db.get(Media, uuid.UUID(a["id"]))
        assert row is not None and row.attempts == 1


async def test_purge_user_media_clears_files_for_account_deletion(
    client: httpx.AsyncClient, auth: dict[str, str], storage: LocalStorage
) -> None:
    me = uuid.UUID((await client.get("/v1/me", headers=auth)).json()["id"])
    await upload(client, auth, make_image())
    await upload(client, auth, make_image())
    async with SessionLocal() as db:
        assert await service.purge_user_media(db, storage, me) == 2
    assert not list((storage.root / "public").rglob("*.webp"))


async def test_sweep_removes_photos_whose_post_is_gone(
    client: httpx.AsyncClient, auth: dict[str, str], storage: LocalStorage
) -> None:
    a = await upload(client, auth, make_image())
    me = uuid.UUID((await client.get("/v1/me", headers=auth)).json()["id"])
    async with SessionLocal() as db:
        await service.attach(db, me, [uuid.UUID(a["id"])])  # in a post that no longer exists
        await db.commit()
        out = await service.sweep(db, storage)
    assert out["orphaned"] == 1
    assert not list((storage.root / "public").rglob("*.webp"))


async def test_a_space_cover_photo(
    client: httpx.AsyncClient, auth: dict[str, str], storage: LocalStorage
) -> None:
    about = "Books, slowly, with tea and no pressure to finish anything."
    first = await upload(client, auth, make_image())
    r = await client.post(
        "/v1/spaces",
        headers=auth,
        json={"title": "Quiet readers", "about": about, "colour": "#FFF1C7", "cover": first["id"]},
    )
    slug = r.json()["id"]
    space = (await client.get("/v1/spaces/discover?q=quiet", headers=auth)).json()[0]
    assert space["cover"]["id"] == first["id"] and space["cover"]["variants"]

    # the clean-up leaves a cover that is in use alone
    async with SessionLocal() as db:
        assert (await service.sweep(db, storage))["orphaned"] == 0

    # a new cover replaces the old one, whose files go
    second = await upload(client, auth, make_image(size=(900, 600)))
    assert (
        await client.patch(f"/v1/spaces/{slug}", headers=auth, json={"cover": second["id"]})
    ).status_code == 204
    space = (await client.get("/v1/spaces/discover?q=quiet", headers=auth)).json()[0]
    assert space["cover"]["id"] == second["id"]
    assert (await client.get(f"/v1/media/{first['id']}", headers=auth)).status_code == 404

    # removing it leaves the space with its colour and mark
    assert (
        await client.patch(f"/v1/spaces/{slug}", headers=auth, json={"cover": None})
    ).status_code == 204
    assert (await client.get("/v1/spaces/discover?q=quiet", headers=auth)).json()[0][
        "cover"
    ] is None
    assert not list((storage.root / "public").rglob("*.webp"))


async def test_a_spaces_picture_apart_from_its_cover(
    client: httpx.AsyncClient, auth: dict[str, str], storage: LocalStorage
) -> None:
    about = "For people who read slowly, and like to talk about it after."
    one, two = [await upload(client, auth, make_image()) for _ in range(2)]
    body = {"title": "Quiet readers", "about": about, "colour": "#FFF1C7", "ours": True}
    slug = (await client.post("/v1/spaces", headers=auth, json=body)).json()["id"]

    async def looks(**change: Any) -> tuple[str, str | None, str | None]:
        if change:
            r = await client.patch(f"/v1/spaces/{slug}", headers=auth, json=change)
            assert r.status_code == 204, r.text
        s = (await client.get(f"/v1/spaces/{slug}", headers=auth)).json()
        return s["initial"], *(s[k] and s[k]["id"] for k in ("picture", "cover"))

    assert await looks() == ("", None, None)
    assert await looks(mark="☕", cover=one["id"]) == (
        "☕",
        None,
        one["id"],
    )  # an emoji, and a cover
    assert await looks(picture=one["id"]) == ("☕", one["id"], one["id"])  # one photo as both
    assert await looks(cover=two["id"]) == ("☕", one["id"], two["id"])  # the picture stays
    assert await looks(picture=None, ours=True) == (
        "",
        None,
        two["id"],
    )  # nobody uses the first now
    assert (await client.get(f"/v1/media/{one['id']}", headers=auth)).status_code == 404


async def test_describing_a_photo_for_people_who_cannot_see_it(
    client: httpx.AsyncClient, auth: dict[str, str]
) -> None:
    a = await upload(client, auth, make_image())
    r = await client.patch(
        f"/v1/media/{a['id']}", headers=auth, json={"alt_text": "  Tea on a windowsill  "}
    )
    assert r.status_code == 200 and r.json()["alt_text"] == "Tea on a windowsill"
    assert (
        await client.patch(f"/v1/media/{a['id']}", headers=auth, json={"alt_text": "x" * 501})
    ).status_code == 422
    other = bearer(await signup(client, 2))
    assert (
        await client.patch(f"/v1/media/{a['id']}", headers=other, json={"alt_text": "mine now"})
    ).status_code == 404
    r = await client.patch(f"/v1/media/{a['id']}", headers=auth, json={"alt_text": None})
    assert r.json()["alt_text"] is None
