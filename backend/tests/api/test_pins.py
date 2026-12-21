"""Pinning: posts to the top of your profile, and photos and collections in your album."""

import httpx
import pytest

from tests.api.test_album import Who, album, photo, trio  # noqa: F401  (trio is a fixture)
from tests.api.test_circle import person
from tests.api.test_safety import post

pytestmark = pytest.mark.usefixtures("seeded")


async def test_two_posts_pin_to_the_top_of_a_profile(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    first, second, third = [await post(client, a[0], t) for t in ("one", "two", "three")]

    async def profile() -> list[str]:
        r = await client.get(f"/v1/people/{a[1]}/posts", headers=b[0])
        return [p["id"] for p in r.json()]

    assert await profile() == [third, second, first]
    assert (
        await client.patch(f"/v1/me/posts/{first}", headers=a[0], json={"pinned": True})
    ).status_code == 204
    assert await profile() == [first, third, second]
    await client.patch(f"/v1/me/posts/{second}", headers=a[0], json={"pinned": True})
    assert await profile() == [second, first, third]  # the newest pin first
    shown = (await client.get(f"/v1/posts/{first}", headers=b[0])).json()
    assert shown["pinned"] is True
    r = await client.patch(f"/v1/me/posts/{third}", headers=a[0], json={"pinned": True})
    assert r.status_code == 422  # two at most
    await client.patch(f"/v1/me/posts/{second}", headers=a[0], json={"pinned": False})
    assert await profile() == [first, third, second]
    # the space's own feed keeps time order
    feed = [p["id"] for p in (await client.get("/v1/feed", headers=b[0])).json()]
    assert feed.index(third) < feed.index(first)


async def test_photos_and_collections_can_be_pinned(
    client: httpx.AsyncClient,
    trio: tuple[Who, Who, Who],  # noqa: F811
) -> None:
    a, b, _ = trio
    one = await photo(client, a)
    r = await client.patch(f"/v1/album/{one['id']}", json={"pinned": True}, headers=a[0])
    assert r.status_code == 200 and r.json()["pinned"] is True
    early = (
        await client.post("/v1/album/collections", json={"name": "Early"}, headers=a[0])
    ).json()
    late = (await client.post("/v1/album/collections", json={"name": "Late"}, headers=a[0])).json()
    names = [c["name"] for c in (await album(client, a)).json()["collections"]]
    assert names == ["Early", "Late"]
    r = await client.patch(
        f"/v1/album/collections/{late['id']}", json={"pinned": True}, headers=a[0]
    )
    assert r.json()["pinned"] is True
    names = [c["name"] for c in (await album(client, a)).json()["collections"]]
    assert names == ["Late", "Early"]  # pinned first
    assert early["pinned"] is False
    friend = (await album(client, b, of=a)).json()
    assert [p["pinned"] for p in friend["photos"]] == [True]
