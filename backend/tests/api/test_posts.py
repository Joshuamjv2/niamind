import uuid
from typing import Any

import httpx
import pytest

from app.modules.media.storage import LocalStorage
from tests.helpers import bearer, signup

pytestmark = pytest.mark.usefixtures("seeded")


async def person(client: httpx.AsyncClient, n: int, *spaces: str) -> dict[str, str]:
    h = bearer(await signup(client, n))
    for s in spaces:
        assert (await client.post(f"/v1/spaces/{s}/join", headers=h)).status_code == 200
    return h


async def post(client: httpx.AsyncClient, h: dict[str, str], **body: Any) -> str:
    r = await client.post(
        "/v1/posts",
        headers=h,
        json={"space_id": "night-owls", "kind": "words", "text": "Some nights are long.", **body},
    )
    assert r.status_code == 201, r.text
    pid: str = r.json()["id"]
    return pid


async def test_post_words_and_see_it_in_the_feed(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    pid = await post(
        client,
        a,
        words={"bg": "#F5C242", "font": "hand", "size": "big", "align": "center"},
        mood="Tired",
    )
    feed = (await client.get("/v1/feed", headers=b)).json()
    assert [p["id"] for p in feed] == [pid]
    p = feed[0]
    assert p["space_id"] == "night-owls"
    assert p["author"]["handle"] == "@quiet_fox1"
    assert set(p["author"]["avatar"]) == {
        "ours",
        "bg",
        "top",
        "skin",
        "face",
        "eyes",
        "brows",
        "mouth",
        "cheeks",
        "hair",
        "hair_colour",
        "wrap",
        "glasses",
        "beard",
        "earrings",
    }
    assert (p["mine"], p["liked"], p["comment_count"], p["mood"]) == (False, False, 0, "Tired")
    assert p["words"] == {
        "bg": "#F5C242",
        "fg": None,
        "font": "hand",
        "size": "big",
        "align": "center",
    }
    assert (await client.get("/v1/feed", headers=a)).json()[0]["mine"] is True


async def test_lists_and_recordings(client: httpx.AsyncClient, storage: LocalStorage) -> None:
    a = await person(client, 1, "night-owls")
    up = await client.post(
        "/v1/voice?secs=12",
        headers={**a, "content-type": "audio/webm"},
        content=b"\x1aE\xdf\xa3" + b"\x00" * 200,
    )
    ref = up.json()["ref"]
    lid = await post(
        client,
        a,
        kind="list",
        text="",
        list={"title": "Small wins", "items": [" Slept ", "", "Ate"]},
    )
    vid = await post(
        client,
        a,
        kind="voice",
        text="Said it out loud.",
        voice={"ref": ref, "secs": 12},
    )
    got = {p["id"]: p for p in (await client.get("/v1/feed", headers=a)).json()}
    assert got[lid]["list"] == {"title": "Small wins", "items": ["Slept", "Ate"]}
    assert got[vid]["voice"]["ref"] == ref and got[vid]["voice"]["secs"] == 12
    assert got[vid]["voice"]["url"].endswith(".webm")


@pytest.mark.parametrize(
    "body",
    [
        {"kind": "words", "text": "   "},
        {"kind": "list", "text": ""},
        {"kind": "voice", "voice": {"ref": "https://evil.example/x", "secs": 5}},
        {"kind": "voice", "voice": {"ref": "device:a", "secs": 600}},
        {"kind": "words", "text": "hi", "words": {"bg": "url(x)"}},
        {"kind": "words", "text": "hi", "mood": "Furious"},
        {"kind": "photo", "text": "hi"},
    ],
)
async def test_bad_posts_are_refused(client: httpx.AsyncClient, body: dict[str, Any]) -> None:
    a = await person(client, 1, "night-owls")
    r = await client.post("/v1/posts", headers=a, json={"space_id": "night-owls", **body})
    assert r.status_code == 422


async def test_you_can_only_post_where_you_are(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    about = "Books, slowly, with tea and no pressure to finish anything."
    new = {"title": "Slow readers", "about": about, "colour": "#FFF1C7"}
    assert (await client.post("/v1/spaces", headers=a, json=new)).status_code == 201
    for space in ("animals", "slow-readers"):  # not in it / waiting for the team
        r = await client.post(
            "/v1/posts", headers=a, json={"space_id": space, "kind": "words", "text": "hi"}
        )
        assert r.status_code == 403


async def test_feed_shows_only_your_spaces_and_respects_filters(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls", "animals")
    outsider = await person(client, 2, "new-city")
    n = await post(client, a)
    m = await post(client, a, space_id="animals", text="The cat says hi.")
    assert (await client.get("/v1/feed", headers=outsider)).json() == []
    assert [p["id"] for p in (await client.get("/v1/feed?space=animals", headers=a)).json()] == [m]
    assert [p["id"] for p in (await client.get("/v1/feed?muted=animals", headers=a)).json()] == [n]
    assert (await client.get(f"/v1/posts/{n}", headers=outsider)).status_code == 404


async def test_hearts_are_private(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    c = await person(client, 3, "night-owls")
    pid = await post(client, a)
    for h in (b, c):
        assert (await client.put(f"/v1/posts/{pid}/heart", headers=h)).status_code == 204
    assert (
        await client.put(f"/v1/posts/{pid}/heart", headers=b)
    ).status_code == 204  # twice is fine
    seen_by_b = (await client.get(f"/v1/posts/{pid}", headers=b)).json()
    assert seen_by_b["liked"] is True
    assert (
        "likers" not in seen_by_b and seen_by_b["like_count"] is None
    )  # no totals on someone else's post
    assert (await client.get(f"/v1/posts/{pid}", headers=a)).json()[
        "like_count"
    ] == 2  # the author sees the count
    assert (await client.get("/v1/feed", headers=a)).json()[0]["like_count"] == 2
    mine = (await client.get("/v1/me/posts", headers=a)).json()[0]
    assert [p["handle"] for p in mine["likers"]] == ["@quiet_fox2", "@quiet_fox3"]
    assert mine["new_likes"] == 2
    assert (await client.post(f"/v1/me/posts/{pid}/seen", headers=a)).status_code == 204
    assert (await client.get("/v1/me/posts", headers=a)).json()[0]["new_likes"] == 0
    assert (await client.delete(f"/v1/posts/{pid}/heart", headers=b)).status_code == 204
    assert (await client.get(f"/v1/posts/{pid}", headers=b)).json()["liked"] is False
    # someone else's list of your posts is not a thing
    assert (await client.get("/v1/me/posts", headers=b)).json() == []


async def test_comments_and_one_level_of_replies(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    pid = await post(client, a)
    root = (
        await client.post(f"/v1/posts/{pid}/comments", headers=b, json={"text": " Same here. "})
    ).json()["id"]
    reply = (
        await client.post(
            f"/v1/posts/{pid}/comments", headers=a, json={"text": "Thank you", "parent": root}
        )
    ).json()["id"]
    nested = await client.post(
        f"/v1/posts/{pid}/comments", headers=b, json={"text": "deeper", "parent": reply}
    )
    assert nested.json()["error"]["code"] == "bad_parent"
    assert (
        await client.post(f"/v1/posts/{pid}/comments", headers=b, json={"text": "   "})
    ).status_code == 422
    thread = (await client.get(f"/v1/posts/{pid}/comments", headers=a)).json()["comments"]
    assert [(c["text"], c["parent"]) for c in thread] == [("Same here.", None), ("Thank you", root)]
    assert (await client.get(f"/v1/posts/{pid}", headers=b)).json()["comment_count"] == 2
    mine = (await client.get("/v1/me/posts", headers=a)).json()[0]
    assert mine["new_comments"] == 1  # your own reply is not news to you


async def test_comments_and_replies_can_be_liked(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    pid = await post(client, a)
    root = (
        await client.post(f"/v1/posts/{pid}/comments", headers=b, json={"text": "Same here."})
    ).json()["id"]
    reply = (
        await client.post(
            f"/v1/posts/{pid}/comments", headers=a, json={"text": "Thank you", "parent": root}
        )
    ).json()["id"]
    assert (await client.put(f"/v1/comments/{root}/heart", headers=a)).status_code == 204
    assert (await client.put(f"/v1/comments/{reply}/heart", headers=b)).status_code == 204
    assert (
        await client.put(f"/v1/comments/{reply}/heart", headers=a)
    ).status_code == 204  # your own
    by_b = {
        c["id"]: c
        for c in (await client.get(f"/v1/posts/{pid}/comments", headers=b)).json()["comments"]
    }
    assert by_b[root]["like_count"] == 1  # b wrote it, so b sees the number
    assert by_b[reply]["liked"] is True and by_b[reply]["like_count"] is None  # not b's: no number
    by_a = {
        c["id"]: c
        for c in (await client.get(f"/v1/posts/{pid}/comments", headers=a)).json()["comments"]
    }
    assert by_a[reply]["like_count"] == 2 and by_a[root]["liked"] is True
    assert (await client.delete(f"/v1/comments/{root}/heart", headers=a)).status_code == 204
    by_a = {
        c["id"]: c
        for c in (await client.get(f"/v1/posts/{pid}/comments", headers=a)).json()["comments"]
    }
    assert by_a[root]["liked"] is False
    missing = await client.put("/v1/comments/01a260d9-6a5c-71cc-bc36-c7828efe506c/heart", headers=a)
    assert missing.status_code == 404


async def test_you_can_like_your_own_post(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    pid = await post(client, a)
    assert (await client.put(f"/v1/posts/{pid}/heart", headers=a)).status_code == 204
    mine = (await client.get(f"/v1/posts/{pid}", headers=a)).json()
    assert mine["liked"] is True and mine["like_count"] == 1


async def test_private_and_remove(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    pid = await post(client, a)
    assert (
        await client.patch(f"/v1/me/posts/{pid}", headers=a, json={"private": True})
    ).status_code == 204
    assert (await client.get("/v1/feed", headers=b)).json() == []
    assert (await client.get(f"/v1/posts/{pid}", headers=b)).status_code == 404
    assert (await client.get("/v1/me/posts", headers=a)).json()[0]["private"] is True
    assert (
        await client.patch(f"/v1/me/posts/{pid}", headers=b, json={"private": False})
    ).status_code == 404
    assert (await client.delete(f"/v1/me/posts/{pid}", headers=b)).status_code == 404
    assert (await client.delete(f"/v1/me/posts/{pid}", headers=a)).status_code == 204
    assert (await client.get("/v1/me/posts", headers=a)).json() == []


async def test_a_post_with_photos(client: httpx.AsyncClient, storage: Any) -> None:
    from tests.api.test_media import upload
    from tests.helpers import make_image

    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    first = (await upload(client, a, make_image()))["id"]
    second = (await upload(client, a, make_image(size=(600, 900))))["id"]

    # photos alone are enough; their order is kept
    pid = await post(client, a, text="", photos=[second, first])
    p = (await client.get("/v1/feed", headers=b)).json()[0]
    assert p["id"] == pid and p["text"] == ""
    assert [m["id"] for m in p["photos"]] == [second, first]
    assert p["photos"][0]["variants"] and p["photos"][0]["height"] > p["photos"][0]["width"]

    # a photo can be in one post only, and only its owner can use it
    r = await client.post(
        "/v1/posts", headers=a, json={"space_id": "night-owls", "kind": "words", "photos": [first]}
    )
    assert r.status_code == 409
    theirs = (await upload(client, b, make_image()))["id"]
    r = await client.post(
        "/v1/posts", headers=a, json={"space_id": "night-owls", "kind": "words", "photos": [theirs]}
    )
    assert r.status_code == 404
    # nothing half-made was left behind by the failed attempts
    assert len((await client.get("/v1/feed", headers=b)).json()) == 1

    # deleting the post deletes its photo files
    assert list((storage.root / "public").rglob("*.webp"))
    assert (await client.delete(f"/v1/me/posts/{pid}", headers=a)).status_code == 204
    assert (await client.get(f"/v1/media/{first}", headers=a)).status_code == 404
    left = {p.parent.name for p in (storage.root / "public").rglob("*.webp")}
    assert len(left) == 1  # only b's unused photo


async def test_lists_cannot_carry_photos(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    r = await client.post(
        "/v1/posts",
        headers=a,
        json={
            "space_id": "night-owls",
            "kind": "list",
            "list": {"title": "t", "items": ["x"]},
            "photos": [str(uuid.uuid4())],
        },
    )
    assert r.status_code == 422


async def test_the_feed_pages_back_through_older_posts(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.modules.posts import reading  # where the feed reads its page size

    a = await person(client, 1, "night-owls")
    made = [await post(client, a, text=f"post {i}") for i in range(7)]  # oldest first
    monkeypatch.setattr(reading, "FEED_LIMIT", 3)
    seen: list[str] = []
    before: str | None = None
    while True:
        url = "/v1/feed" + (f"?before={before}" if before else "")
        page = [p["id"] for p in (await client.get(url, headers=a)).json()]
        seen += page
        if len(page) < 3:
            break
        before = page[-1]
    assert seen == list(reversed(made))  # every post once, newest first
    gone = (await client.get(f"/v1/feed?before={uuid.uuid4()}", headers=a)).json()
    assert gone == []


async def test_a_profile_shows_only_posts_you_could_already_see(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls", "animals")
    b = await person(client, 2, "night-owls")
    me = (await client.get("/v1/me", headers=a)).json()["id"]
    shared = await post(client, a, space_id="night-owls", text="In the space we share")
    await post(client, a, space_id="animals", text="In a space you are not in")
    hidden = await post(client, a, space_id="night-owls", text="Kept to myself")
    await client.patch(f"/v1/me/posts/{hidden}", headers=a, json={"private": True})

    got = (await client.get(f"/v1/people/{me}/posts", headers=b)).json()
    assert [p["id"] for p in got] == [shared]
    assert got[0]["author"]["id"] == me and got[0]["like_count"] is None
    # your own: everything you haven't made private, from all your spaces
    own = (await client.get(f"/v1/people/{me}/posts", headers=a)).json()
    assert len(own) == 2
    # narrowed to one space
    there = (await client.get(f"/v1/people/{me}/posts?space=animals", headers=a)).json()
    assert [p["text"] for p in there] == ["In a space you are not in"]
    assert (await client.get(f"/v1/people/{me}/posts?space=animals", headers=b)).json() == []


async def test_leaving_a_space_takes_your_posts_out_of_sight_until_you_come_back(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    theirs = await post(client, b, text="Leaving soon.")
    mine = await post(client, a, text="Staying.")
    await client.post(f"/v1/posts/{mine}/comments", headers=b, json={"text": "Glad you're here."})

    assert (await client.post("/v1/spaces/night-owls/leave", headers=b)).status_code == 204
    seen = {p["id"] for p in (await client.get("/v1/feed", headers=a)).json()}
    assert theirs not in seen and mine in seen
    assert (await client.get(f"/v1/posts/{theirs}", headers=a)).status_code == 404
    # their comment on someone else's post stays, without their name
    thread = (await client.get(f"/v1/posts/{mine}/comments", headers=a)).json()
    said = thread["comments"] if isinstance(thread, dict) else thread
    assert said[0]["text"] == "Glad you're here."
    assert said[0]["author"]["name"] == "Someone who left" and said[0]["author"]["id"] == "left"
    # nothing was deleted: come back and it's all there again
    assert (await client.post("/v1/spaces/night-owls/join", headers=b)).status_code == 200
    assert theirs in {p["id"] for p in (await client.get("/v1/feed", headers=a)).json()}
    said = (await client.get(f"/v1/posts/{mine}/comments", headers=a)).json()
    said = said["comments"] if isinstance(said, dict) else said
    assert said[0]["author"]["name"] != "Someone who left"


async def test_a_recording_can_carry_photos(client: httpx.AsyncClient, storage: Any) -> None:
    from tests.api.test_media import upload
    from tests.helpers import make_image

    a = await person(client, 1, "night-owls")
    pic = (await upload(client, a, make_image()))["id"]
    ref = (
        await client.post(
            "/v1/voice?secs=4",
            headers={**a, "content-type": "audio/webm"},
            content=b"\x1aE\xdf\xa3" + b"\x00" * 200,
        )
    ).json()["ref"]
    pid = await post(
        client,
        a,
        kind="voice",
        text="Rain on the roof.",
        voice={"ref": ref, "secs": 4},
        photos=[pic],
    )
    got = (await client.get(f"/v1/posts/{pid}", headers=a)).json()
    assert got["voice"]["ref"] == ref and [m["id"] for m in got["photos"]] == [pic]


async def test_keeping_a_post_to_come_back_to(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    first = await post(client, b, text="Worth keeping.")
    second = await post(client, b, text="This too.")
    assert (await client.put(f"/v1/posts/{first}/keep", headers=a)).status_code == 204
    assert (await client.put(f"/v1/posts/{second}/keep", headers=a)).status_code == 204
    assert (
        await client.put(f"/v1/posts/{second}/keep", headers=a)
    ).status_code == 204  # twice is fine
    kept = (await client.get("/v1/me/kept", headers=a)).json()
    assert [p["id"] for p in kept] == [second, first]  # newest kept first
    assert all(p["kept"] for p in kept)
    feed = {p["id"]: p for p in (await client.get("/v1/feed", headers=a)).json()}
    assert feed[first]["kept"] is True
    # private: the writer isn't told, and sees nothing kept on their side
    assert (await client.get("/v1/feed", headers=b)).json()[0]["kept"] is False
    assert (await client.get("/v1/me/kept", headers=b)).json() == []
    # let go
    assert (await client.delete(f"/v1/posts/{first}/keep", headers=a)).status_code == 204
    assert [p["id"] for p in (await client.get("/v1/me/kept", headers=a)).json()] == [second]
    # a post you can't see can't be kept
    c = await person(client, 3)
    assert (await client.put(f"/v1/posts/{first}/keep", headers=c)).status_code == 404


async def test_every_mood_the_app_offers_can_be_posted(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    for mood in ["Happy", "Tired", "Hopeful", "Proud", "Restless", "Low"]:
        await post(client, a, text=f"Feeling {mood}.", mood=mood)
