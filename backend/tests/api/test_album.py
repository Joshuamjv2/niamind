from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update

from app.config import get_settings
from app.db import SessionLocal
from app.modules.media import service as media
from app.modules.media.models import Media
from app.modules.media.storage import LocalStorage
from tests.api.test_circle import friends, person
from tests.api.test_media import upload
from tests.helpers import make_image

pytestmark = pytest.mark.usefixtures("seeded")

Who = tuple[dict[str, str], str]


async def photo(client: httpx.AsyncClient, who: Who, **body: Any) -> dict[str, Any]:
    """A photo shared with friends, unless `private` is given."""
    pic = await upload(client, who[0], make_image(size=(900, 600)))
    body.setdefault("private", False)
    r = await client.post("/v1/album", json={"media_id": pic["id"], **body}, headers=who[0])
    assert r.status_code == 201, r.text
    out: dict[str, Any] = r.json()
    return out


async def album(client: httpx.AsyncClient, who: Who, of: Who | None = None) -> httpx.Response:
    return await client.get(
        "/v1/album" if of is None else f"/v1/people/{of[1]}/album", headers=who[0]
    )


@pytest.fixture
async def trio(client: httpx.AsyncClient, storage: LocalStorage) -> tuple[Who, Who, Who]:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    c = await person(client, 3, "night-owls")
    await friends(client, a, b)
    return a, b, c


async def test_only_friends_see_an_album_and_never_the_photos_kept_just_for_you(
    client: httpx.AsyncClient, trio: tuple[Who, Who, Who]
) -> None:
    a, b, c = trio
    shown = await photo(client, a, words="  The hill,\n at  dusk ")
    hidden = await photo(client, a, private=True)
    assert shown["words"] == "The hill, at dusk" and shown["private"] is False
    assert shown["photo"]["variants"] and shown["hearts"] == 0

    mine = (await album(client, a)).json()
    assert mine["mine"] is True and [p["id"] for p in mine["photos"]] == [hidden["id"], shown["id"]]

    friend = (await album(client, b, of=a)).json()
    assert friend["mine"] is False and friend["owner"]["id"] == a[1]
    assert [p["id"] for p in friend["photos"]] == [shown["id"]]
    assert friend["photos"][0]["hearts"] is None and friend["new_hearts"] is None

    # sharing a space is not enough: friends only
    r = await album(client, c, of=a)
    assert r.status_code == 403 and r.json()["error"]["code"] == "not_friends"
    # and once they are not friends any more, it closes again
    assert (await client.delete(f"/v1/circle/friends/{a[1]}", headers=b[0])).status_code == 204
    assert (await album(client, b, of=a)).status_code == 403
    # asking for your own id is your own album
    assert (await album(client, a, of=a)).json()["mine"] is True


async def test_hearts_are_private_the_owner_sees_who_and_only_new_ones_count(
    client: httpx.AsyncClient, trio: tuple[Who, Who, Who]
) -> None:
    a, b, c = trio
    p = await photo(client, a)
    hidden = await photo(client, a, private=True)
    assert (await client.put(f"/v1/album/{p['id']}/heart", headers=b[0])).status_code == 204
    assert (
        await client.put(f"/v1/album/{p['id']}/heart", headers=b[0])
    ).status_code == 204  # twice
    # not a friend, and not the photos kept private
    assert (await client.put(f"/v1/album/{p['id']}/heart", headers=c[0])).status_code == 404
    assert (await client.put(f"/v1/album/{hidden['id']}/heart", headers=b[0])).status_code == 404

    seen_by_b = (await album(client, b, of=a)).json()["photos"][0]
    assert seen_by_b["hearted"] is True and seen_by_b["hearts"] is None
    mine = (await album(client, a)).json()
    got = next(x for x in mine["photos"] if x["id"] == p["id"])
    assert got["hearts"] == 1 and got["new_hearts"] == 1 and mine["new_hearts"] == 1

    who = (await client.get(f"/v1/album/{p['id']}/hearts", headers=a[0])).json()["people"]
    assert [x["id"] for x in who] == [b[1]]
    assert (await album(client, a)).json()["new_hearts"] == 0  # looked: seen
    # only the owner may ask who
    assert (await client.get(f"/v1/album/{p['id']}/hearts", headers=b[0])).status_code == 404

    assert (await client.delete(f"/v1/album/{p['id']}/heart", headers=b[0])).status_code == 204
    assert (await album(client, b, of=a)).json()["photos"][0]["hearted"] is False


async def test_words_privacy_date_and_collections_can_change(
    client: httpx.AsyncClient, trio: tuple[Who, Who, Who]
) -> None:
    a, b, _ = trio
    walks = (
        await client.post("/v1/album/collections", json={"name": " Sunday  walks "}, headers=a[0])
    ).json()
    tea = (await client.post("/v1/album/collections", json={"name": "Tea"}, headers=a[0])).json()
    assert walks["name"] == "Sunday walks"
    a_year_ago = (datetime.now(UTC).date() - timedelta(days=365)).isoformat()
    p = await photo(client, a, collections=[walks["id"]], taken_on=a_year_ago)
    assert p["collections"] == [walks["id"]] and p["taken_on"] == a_year_ago

    r = await client.patch(
        f"/v1/album/{p['id']}",
        json={"words": "Kampala from the hill", "collections": [tea["id"], tea["id"]]},
        headers=a[0],
    )
    assert r.status_code == 200 and r.json()["collections"] == [tea["id"]]
    assert r.json()["words"] == "Kampala from the hill"

    # a friend sees only the collections holding something they can see
    assert [c["name"] for c in (await album(client, b, of=a)).json()["collections"]] == ["Tea"]
    await client.patch(f"/v1/album/{p['id']}", json={"private": True}, headers=a[0])
    friend = (await album(client, b, of=a)).json()
    assert friend["photos"] == [] and friend["collections"] == []
    assert len((await album(client, a)).json()["collections"]) == 2

    renamed = await client.patch(
        f"/v1/album/collections/{tea['id']}", json={"name": "Slow mornings"}, headers=a[0]
    )
    assert renamed.json()["name"] == "Slow mornings"
    assert (
        await client.delete(f"/v1/album/collections/{tea['id']}", headers=a[0])
    ).status_code == 204
    left = (await album(client, a)).json()
    assert left["photos"][0]["collections"] == [] and [c["id"] for c in left["collections"]] == [
        walks["id"]
    ]

    # someone else's collections, photos and dates are refused
    bad = await client.patch(f"/v1/album/{p['id']}", json={"words": "mine now"}, headers=b[0])
    assert bad.status_code == 404
    theirs = await client.post("/v1/album/collections", json={"name": "B's"}, headers=b[0])
    r = await client.patch(
        f"/v1/album/{p['id']}", json={"collections": [theirs.json()["id"]]}, headers=a[0]
    )
    assert r.status_code == 404
    future = (date.today() + timedelta(days=5)).isoformat()
    r = await client.patch(f"/v1/album/{p['id']}", json={"taken_on": future}, headers=a[0])
    assert r.status_code == 422 and r.json()["error"]["code"] == "bad_date"
    r = await client.post("/v1/album/collections", json={"name": "   "}, headers=a[0])
    assert r.status_code == 422
    assert (
        await client.patch(f"/v1/album/collections/{walks['id']}", json={"name": "x"}, headers=b[0])
    ).status_code == 404
    assert (
        await client.delete(f"/v1/album/collections/{walks['id']}", headers=b[0])
    ).status_code == 404


async def test_a_photo_goes_in_once_and_deleting_it_removes_its_files(
    client: httpx.AsyncClient, trio: tuple[Who, Who, Who], storage: LocalStorage
) -> None:
    a, b, _ = trio
    p = await photo(client, a)
    again = await client.post("/v1/album", json={"media_id": p["photo"]["id"]}, headers=a[0])
    assert again.status_code == 409 and again.json()["error"]["code"] == "media_in_use"
    # someone else's upload cannot go in your album
    pic = await upload(client, b[0], make_image(size=(300, 300)))
    assert (
        await client.post("/v1/album", json={"media_id": pic["id"]}, headers=a[0])
    ).status_code == 404

    # the sweep leaves album photos alone, however old
    async with SessionLocal() as db:
        await db.execute(update(Media).values(ready_at=datetime.now(UTC) - timedelta(days=30)))
        await db.commit()
        await media.sweep(db, storage)
    assert len((await album(client, a)).json()["photos"]) == 1

    assert (await client.put(f"/v1/album/{p['id']}/heart", headers=b[0])).status_code == 204
    assert (await client.delete(f"/v1/album/{p['id']}", headers=b[0])).status_code == 404
    assert (await client.delete(f"/v1/album/{p['id']}", headers=a[0])).status_code == 204
    assert (await album(client, a)).json()["photos"] == []
    async with SessionLocal() as db:
        assert await db.scalar(select(Media).where(Media.id == p["photo"]["id"])) is None
    token = p["photo"]["variants"][0]["url"].split("/photos/")[1].split("/")[0]
    assert not list((storage.root / "public" / "photos" / token).glob("*"))


async def test_an_album_has_room_for_so_many(
    client: httpx.AsyncClient, trio: tuple[Who, Who, Who], monkeypatch: pytest.MonkeyPatch
) -> None:
    a, _, _ = trio
    monkeypatch.setattr(get_settings(), "album_max_photos", 1)
    await photo(client, a)
    pic = await upload(client, a[0], make_image(size=(300, 300)))
    r = await client.post("/v1/album", json={"media_id": pic["id"]}, headers=a[0])
    assert r.status_code == 422 and r.json()["error"]["code"] == "album_full"


async def test_too_many_collections(client: httpx.AsyncClient, trio: tuple[Who, Who, Who]) -> None:
    a, _, _ = trio
    for n in range(20):
        r = await client.post("/v1/album/collections", json={"name": f"Set {n}"}, headers=a[0])
        assert r.status_code == 201
    r = await client.post("/v1/album/collections", json={"name": "One more"}, headers=a[0])
    assert r.status_code == 422 and r.json()["error"]["code"] == "too_many_collections"


async def test_someone_who_is_gone_has_no_album(
    client: httpx.AsyncClient, trio: tuple[Who, Who, Who]
) -> None:
    a, _, _ = trio
    r = await client.get("/v1/people/00000000-0000-7000-8000-000000000000/album", headers=a[0])
    assert r.status_code == 404


async def test_a_new_photo_is_just_for_you_until_you_share_it(
    client: httpx.AsyncClient, trio: tuple[Who, Who, Who]
) -> None:
    a, b, _ = trio
    pic = await upload(client, a[0], make_image(size=(300, 300)))
    r = await client.post("/v1/album", json={"media_id": pic["id"]}, headers=a[0])
    assert r.status_code == 201 and r.json()["private"] is True
    assert (await album(client, b, of=a)).json()["photos"] == []
    await client.patch(f"/v1/album/{r.json()['id']}", json={"private": False}, headers=a[0])
    assert len((await album(client, b, of=a)).json()["photos"]) == 1


async def test_sharing_a_collection_shares_every_photo_in_it_and_new_ones_too(
    client: httpx.AsyncClient, trio: tuple[Who, Who, Who]
) -> None:
    a, b, _ = trio
    walks = (
        await client.post("/v1/album/collections", json={"name": "Walks"}, headers=a[0])
    ).json()
    assert walks["shared"] is False
    one = await photo(client, a, private=True, collections=[walks["id"]])
    two = await photo(client, a, private=True, collections=[walks["id"]])
    alone = await photo(client, a, private=True)
    assert (await album(client, b, of=a)).json()["photos"] == []

    r = await client.patch(
        f"/v1/album/collections/{walks['id']}", json={"shared": True}, headers=a[0]
    )
    assert r.status_code == 200 and r.json() == {
        "id": walks["id"],
        "name": "Walks",
        "shared": True,
        "pinned": False,
    }
    seen = (await album(client, b, of=a)).json()
    assert {p["id"] for p in seen["photos"]} == {one["id"], two["id"]}
    assert seen["collections"] == [
        {"id": walks["id"], "name": "Walks", "shared": True, "pinned": False}
    ]

    # a photo added to it later is shared with it, whether new or moved in
    pic = await upload(client, a[0], make_image(size=(300, 300)))
    new = await client.post(
        "/v1/album", json={"media_id": pic["id"], "collections": [walks["id"]]}, headers=a[0]
    )
    assert new.json()["private"] is False
    moved = await client.patch(
        f"/v1/album/{alone['id']}", json={"collections": [walks["id"]]}, headers=a[0]
    )
    assert moved.json()["private"] is False
    # one photo can still be kept back on its own
    await client.patch(f"/v1/album/{one['id']}", json={"private": True}, headers=a[0])
    assert len((await album(client, b, of=a)).json()["photos"]) == 3

    # and keeping the collection just for you takes them all back
    r = await client.patch(
        f"/v1/album/collections/{walks['id']}", json={"shared": False}, headers=a[0]
    )
    assert r.json()["shared"] is False
    assert (await album(client, b, of=a)).json()["photos"] == []
    # someone else's collection can't be shared
    r = await client.patch(
        f"/v1/album/collections/{walks['id']}", json={"shared": True}, headers=b[0]
    )
    assert r.status_code == 404
