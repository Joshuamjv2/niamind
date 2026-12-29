"""Sharing posts outside Niamind, and the author's say over comments."""

import httpx
import pytest

from tests.api.test_posts import person, post

pytestmark = pytest.mark.usefixtures("seeded")


async def test_anyone_who_can_see_a_post_can_share_it_without_the_authors_name(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    pid = await post(client, a, text="Some nights the quiet is a kindness.")

    assert (await client.get(f"/p/posts/{pid}")).status_code == 404  # nobody shared it yet
    seen = (await client.get(f"/v1/posts/{pid}", headers=b)).json()
    assert seen["can_share"] is True
    assert seen["share_count"] is None  # only the author sees how many

    r = await client.post(f"/v1/posts/{pid}/share", headers=b, json={"named": True})
    assert r.status_code == 200
    assert r.json()["url"].endswith(f"/posts/{pid}")
    assert r.json()["image"].endswith(f"/p/posts/{pid}/image.png")

    page = await client.get(f"/p/posts/{pid}")
    assert page.status_code == 200
    assert "From someone in Night owls" in page.text
    assert "quiet_fox1" not in page.text  # never the author's name: only they can choose that
    assert '<meta name="robots" content="noindex">' in page.text
    assert 'property="og:image"' in page.text
    # the words themselves, where it's from with one way in, and what Niamind is
    assert "Some nights the quiet is a kindness." in page.text
    assert "Where it’s from" in page.text and "Join Night owls" in page.text
    assert "New to Niamind?" in page.text

    pic = await client.get(f"/p/posts/{pid}/image.png")
    assert pic.status_code == 200
    assert pic.headers["content-type"] == "image/png"
    assert pic.content[:8] == b"\x89PNG\r\n\x1a\n"

    mine = (await client.get(f"/v1/posts/{pid}", headers=a)).json()
    assert (mine["share_count"], mine["shared"]) == (1, True)
    # sharing twice still counts one person
    await client.post(f"/v1/posts/{pid}/share", headers=b, json={})
    assert (await client.get(f"/v1/posts/{pid}", headers=a)).json()["share_count"] == 1


async def test_the_author_chooses_their_name_and_can_stop_sharing(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    pid = await post(client, a)
    r = await client.post(f"/v1/posts/{pid}/share", headers=a, json={"named": True})
    assert r.status_code == 200
    page = (await client.get(f"/p/posts/{pid}")).text
    me = (await client.get("/v1/me", headers=a)).json()
    assert f"{me['display_name']} in Night owls" in page

    assert (await client.delete(f"/v1/me/posts/{pid}/share", headers=a)).status_code == 204
    assert (await client.get(f"/p/posts/{pid}")).status_code == 404
    assert (await client.get(f"/p/posts/{pid}/image.png")).status_code == 404
    # and others can't put it back up
    assert (await client.get(f"/v1/posts/{pid}", headers=b)).json()["can_share"] is False
    r = await client.post(f"/v1/posts/{pid}/share", headers=b, json={})
    assert r.status_code == 403


async def test_private_or_deleted_posts_come_down(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    pid = await post(client, a)
    await client.post(f"/v1/posts/{pid}/share", headers=b, json={})
    assert (await client.get(f"/p/posts/{pid}")).status_code == 200
    await client.patch(f"/v1/me/posts/{pid}", headers=a, json={"private": True})
    assert (await client.get(f"/p/posts/{pid}")).status_code == 404
    assert (await client.get(f"/v1/posts/{pid}", headers=a)).json()["can_share"] is False
    await client.patch(f"/v1/me/posts/{pid}", headers=a, json={"private": False})
    assert (await client.get(f"/p/posts/{pid}")).status_code == 200
    await client.delete(f"/v1/me/posts/{pid}", headers=a)
    assert (await client.get(f"/p/posts/{pid}")).status_code == 404


async def test_the_authors_setting_and_each_posts_switch(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    one = await post(client, a, text="one")
    two = await post(client, a, text="two")
    await client.post(f"/v1/posts/{one}/share", headers=b, json={})

    r = await client.patch("/v1/me/profile", headers=a, json={"posts_shareable": False})
    assert r.json()["profile"]["posts_shareable"] is False
    assert (await client.get(f"/v1/posts/{two}", headers=b)).json()["can_share"] is False
    assert (await client.get(f"/p/posts/{one}")).status_code == 404  # already shared: down too
    # the author can still share their own
    assert (await client.post(f"/v1/posts/{two}/share", headers=a, json={})).status_code == 200
    assert (await client.get(f"/p/posts/{two}")).status_code == 200

    await client.patch("/v1/me/profile", headers=a, json={"posts_shareable": True})
    await client.patch(f"/v1/me/posts/{one}", headers=a, json={"share_open": False})
    assert (await client.get(f"/v1/posts/{one}", headers=b)).json()["can_share"] is False
    assert (await client.get(f"/v1/posts/{two}", headers=b)).json()["can_share"] is True


async def test_people_outside_the_space_cannot_share(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    c = await person(client, 3)
    pid = await post(client, a)
    assert (await client.post(f"/v1/posts/{pid}/share", headers=c, json={})).status_code == 404


async def test_pictures_for_lists_and_photos_less_words(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    lid = await post(
        client,
        a,
        kind="list",
        text="",
        list={"title": "Small things 🌱", "items": ["Tea", "A walk", "Sleep"]},
    )
    styled = await post(
        client,
        a,
        text="Be gentle 💛 with yourself.",
        words={"bg": "paper", "font": "plain", "size": "small", "align": "left"},
    )
    for pid in (lid, styled):
        await client.post(f"/v1/posts/{pid}/share", headers=a, json={})
        r = await client.get(f"/p/posts/{pid}/image.png")
        assert r.status_code == 200 and len(r.content) > 5000


async def test_comments_can_be_turned_off(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    pid = await post(client, a, comments_off=True)
    assert (await client.get(f"/v1/posts/{pid}", headers=b)).json()["comments_off"] is True
    r = await client.post(f"/v1/posts/{pid}/comments", headers=b, json={"text": "hi"})
    assert r.status_code == 403

    await client.patch(f"/v1/me/posts/{pid}", headers=a, json={"comments_off": False})
    r = await client.post(f"/v1/posts/{pid}/comments", headers=b, json={"text": "hi"})
    assert r.status_code == 201
    await client.patch(f"/v1/me/posts/{pid}", headers=a, json={"comments_off": True})
    thread = (await client.get(f"/v1/posts/{pid}/comments", headers=b)).json()["comments"]
    assert [c["text"] for c in thread] == ["hi"]  # what was said stays
    # someone else can't change the author's switches
    r = await client.patch(f"/v1/me/posts/{pid}", headers=b, json={"comments_off": False})
    assert r.status_code == 404


async def test_the_author_or_the_writer_can_remove_a_comment(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    c = await person(client, 3, "night-owls")
    pid = await post(client, a)

    async def comment(h: dict[str, str], text: str, parent: str | None = None) -> str:
        r = await client.post(
            f"/v1/posts/{pid}/comments", headers=h, json={"text": text, "parent": parent}
        )
        cid: str = r.json()["id"]
        return cid

    first = await comment(b, "first")
    await comment(c, "a reply", first)
    second = await comment(c, "second")

    assert (await client.delete(f"/v1/comments/{second}", headers=b)).status_code == 404
    assert (await client.delete(f"/v1/comments/{first}", headers=a)).status_code == 204
    assert (await client.delete(f"/v1/comments/{second}", headers=c)).status_code == 204
    thread = (await client.get(f"/v1/posts/{pid}/comments", headers=a)).json()["comments"]
    assert thread == []  # the reply went with its comment


@pytest.mark.parametrize("path", ["/p/posts/cut-off", "/p/rooms/cut-off", "/p/letters/cut-off"])
async def test_a_mistyped_link_is_a_page_not_an_error(client: httpx.AsyncClient, path: str) -> None:
    r = await client.get(path)
    assert r.status_code == 404
    assert "<h1>" in r.text
