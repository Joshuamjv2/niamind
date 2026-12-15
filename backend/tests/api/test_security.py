"""A security sweep: signed-in people trying to reach what isn't theirs.

Every case is a real person with a real account, guessing or reusing someone else's ids. Each must get
nothing back: 404 (we don't even say it exists) or 403, and never the data.
"""

from typing import Any

import httpx
import pytest

from app.modules.media.storage import LocalStorage
from tests.api.test_circle import arrive_now, friends, letter, person
from tests.api.test_media import upload
from tests.helpers import make_image

pytestmark = pytest.mark.usefixtures("seeded")

DENIED = {403, 404}


def denied(r: httpx.Response) -> bool:
    return r.status_code in DENIED


async def _post(client: httpx.AsyncClient, h: dict[str, str], **body: Any) -> str:
    r = await client.post(
        "/v1/posts",
        headers=h,
        json={"space_id": "night-owls", "kind": "words", "text": "mine", **body},
    )
    assert r.status_code == 201, r.text
    pid: str = r.json()["id"]
    return pid


async def test_posts_only_reach_the_people_in_their_space(client: httpx.AsyncClient) -> None:
    a, _ = await person(client, 1, "night-owls")
    b, _ = await person(client, 2, "night-owls")
    outsider, _ = await person(client, 3, "animals")
    p = await _post(client, a, text="for night owls")
    hidden = await _post(client, a, text="only me")
    assert (
        await client.patch(f"/v1/me/posts/{hidden}", headers=a, json={"private": True})
    ).status_code in (200, 204)
    c = (await client.post(f"/v1/posts/{p}/comments", headers=b, json={"text": "hi"})).json()["id"]

    # someone outside the space gets nothing, however they ask
    for r in [
        await client.get(f"/v1/posts/{p}", headers=outsider),
        await client.get(f"/v1/posts/{p}/comments", headers=outsider),
        await client.post(f"/v1/posts/{p}/comments", headers=outsider, json={"text": "x"}),
        await client.put(f"/v1/posts/{p}/heart", headers=outsider),
        await client.put(f"/v1/comments/{c}/heart", headers=outsider),
        await client.post(
            "/v1/posts",
            headers=outsider,
            json={"space_id": "night-owls", "kind": "words", "text": "sneaking in"},
        ),
    ]:
        assert denied(r), (r.request.method, r.request.url, r.status_code)
    assert (await client.get("/v1/feed", headers=outsider)).json() == []
    assert (await client.get("/v1/feed?space=night-owls", headers=outsider)).json() == []

    # a private post is the author's alone, even inside the space
    for r in [
        await client.get(f"/v1/posts/{hidden}", headers=b),
        await client.get(f"/v1/posts/{hidden}/comments", headers=b),
        await client.post(f"/v1/posts/{hidden}/comments", headers=b, json={"text": "x"}),
        await client.put(f"/v1/posts/{hidden}/heart", headers=b),
    ]:
        assert denied(r), (r.request.method, r.request.url, r.status_code)
    assert hidden not in [x["id"] for x in (await client.get("/v1/feed", headers=b)).json()]

    # nobody but the author can change, delete or mark someone's post as seen
    for r in [
        await client.patch(f"/v1/me/posts/{p}", headers=b, json={"private": True}),
        await client.delete(f"/v1/me/posts/{p}", headers=b),
        await client.post(f"/v1/me/posts/{p}/seen", headers=b),
    ]:
        assert denied(r), (r.request.method, r.request.url, r.status_code)
    assert (await client.get(f"/v1/posts/{p}", headers=a)).status_code == 200

    # your posts list is yours; like counts are the author's alone
    assert p not in [x["id"] for x in (await client.get("/v1/me/posts", headers=b)).json()]
    seen_by_b = (await client.get(f"/v1/posts/{p}", headers=b)).json()
    assert seen_by_b["like_count"] is None
    assert "likers" not in seen_by_b


async def test_photos_belong_to_whoever_uploaded_them(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a, _ = await person(client, 1, "night-owls")
    b, _ = await person(client, 2, "night-owls")
    m = (await upload(client, a, make_image()))["id"]
    for r in [
        await client.get(f"/v1/media/{m}", headers=b),
        await client.delete(f"/v1/media/{m}", headers=b),
        await client.post(f"/v1/media/{m}/complete", headers=b, json={}),
        await client.post(
            "/v1/posts",
            headers=b,
            json={"space_id": "night-owls", "kind": "words", "photos": [m]},
        ),
        await client.post(
            "/v1/spaces",
            headers=b,
            json={
                "title": "Borrowed cover",
                "about": "Trying to use a photo that someone else uploaded as a cover.",
                "colour": "#FFF1C7",
                "cover": m,
            },
        ),
    ]:
        assert r.status_code in DENIED | {422}, (r.request.method, r.request.url, r.status_code)
    # the owner still has it, untouched
    assert (await client.get(f"/v1/media/{m}", headers=a)).status_code == 200


async def test_letters_reach_only_the_person_they_were_written_to(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    c = await person(client, 3, "night-owls")
    await friends(client, a, b)
    sent = await client.post("/v1/letters", headers=a[0], json=letter(b[1]))
    assert sent.status_code == 201, sent.text
    lid = sent.json()["id"]

    # not until it arrives, not even for the person it's to
    assert denied(await client.get(f"/v1/letters/{lid}", headers=b[0]))
    await arrive_now()
    assert (await client.get(f"/v1/letters/{lid}", headers=b[0])).status_code == 200

    # a third person, even one in the same space, can't read, open or return it
    for r in [
        await client.get(f"/v1/letters/{lid}", headers=c[0]),
        await client.post(f"/v1/letters/{lid}/opened", headers=c[0]),
        await client.post(f"/v1/letters/{lid}/return", headers=c[0]),
    ]:
        assert denied(r), (r.request.method, r.request.url, r.status_code)
    listed = (await client.get("/v1/letters", headers=c[0])).text
    assert lid not in listed

    # and you can't write to someone who isn't your friend
    assert denied(await client.post("/v1/letters", headers=c[0], json=letter(a[1])))


async def test_friend_requests_can_only_be_answered_by_the_person_asked(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    c = await person(client, 3, "night-owls")
    stranger = await person(client, 4, "animals")
    assert (
        await client.post("/v1/circle/requests", headers=a[0], json={"to": b[1]})
    ).status_code < 300
    rid = (await client.get("/v1/circle", headers=b[0])).json()["requests"][0]["id"]
    for r in [
        await client.post(f"/v1/circle/requests/{rid}/accept", headers=c[0]),
        await client.delete(f"/v1/circle/requests/{rid}", headers=c[0]),
    ]:
        assert denied(r), (r.request.method, r.request.url, r.status_code)
    assert (await client.get("/v1/circle", headers=b[0])).json()["requests"]  # still there
    # someone who shares nothing with you can't look you up
    assert (await client.get(f"/v1/people/{a[1]}", headers=stranger[0])).status_code == 404
    # and a profile never shows private details
    card = (await client.get(f"/v1/people/{a[1]}", headers=c[0])).json()
    assert "email" not in str(card).lower()


async def test_rooms_stay_inside_their_space_and_only_hosts_run_them(
    client: httpx.AsyncClient,
) -> None:
    host, _ = await person(client, 1, "night-owls")
    guest, _ = await person(client, 2, "night-owls")
    outsider, _ = await person(client, 3, "animals")
    r = await client.post(
        "/v1/rooms",
        headers=host,
        json={"space_id": "night-owls", "title": "Late, quiet", "topic": "slow week", "cap": 4},
    )
    rid = r.json()["id"]
    assert rid not in [x["id"] for x in (await client.get("/v1/rooms", headers=outsider)).json()]
    for r in [
        await client.get(f"/v1/rooms/{rid}", headers=outsider),
        await client.post(f"/v1/rooms/{rid}/join", headers=outsider),
    ]:
        assert denied(r), (r.request.method, r.request.url, r.status_code)

    assert (await client.post(f"/v1/rooms/{rid}/join", headers=guest)).status_code == 204
    await client.post("/v1/me/room/speak", headers=guest)
    msg = await client.post("/v1/me/room/messages", headers=host, json={"text": "welcome"})
    assert msg.status_code < 300, msg.text
    mid = msg.json().get("id")
    assert mid, msg.text
    checks = [
        await client.patch("/v1/me/room", headers=guest, json={"cap": 8}),
        await client.post("/v1/me/room/close", headers=guest),
    ]
    if mid:
        checks.append(await client.put(f"/v1/me/room/messages/{mid}/pin", headers=guest))
    for r in checks:
        assert denied(r), (r.request.method, r.request.url, r.status_code)


async def test_spaces_change_only_by_their_starter(client: httpx.AsyncClient) -> None:
    a, _ = await person(client, 1)
    b, _ = await person(client, 2)
    slug = (
        await client.post(
            "/v1/spaces",
            headers=a,
            json={
                "title": "Mine to keep",
                "about": "A space to check that only its starter can change or delete it.",
                "colour": "#FFF1C7",
            },
        )
    ).json()["id"]
    for r in [
        await client.patch(f"/v1/spaces/{slug}", headers=b, json={"about": "x" * 50}),
        await client.delete(f"/v1/spaces/{slug}", headers=b),
    ]:
        assert denied(r), (r.request.method, r.request.url, r.status_code)


async def test_everything_needs_you_to_be_signed_in(client: httpx.AsyncClient) -> None:
    for method, url in [
        ("GET", "/v1/me"),
        ("GET", "/v1/feed"),
        ("GET", "/v1/me/posts"),
        ("GET", "/v1/letters"),
        ("GET", "/v1/circle"),
        ("GET", "/v1/rooms"),
        ("GET", "/v1/spaces"),
        ("POST", "/v1/media/uploads"),
        ("GET", "/v1/me/room"),
    ]:
        r = await client.request(method, url)
        assert r.status_code == 401, (method, url, r.status_code)
    # a made-up token is no better than none
    r = await client.get("/v1/me", headers={"Authorization": "Bearer not.a.real.token"})
    assert r.status_code == 401


async def test_your_account_is_only_yours(client: httpx.AsyncClient) -> None:
    a, a_id = await person(client, 1)
    b, _ = await person(client, 2)
    me = (await client.get("/v1/me", headers=b)).json()
    assert me["id"] != a_id
    # changing your profile changes nobody else's
    await client.patch("/v1/me/profile", headers=b, json={"about": "Bee"})
    assert (await client.get("/v1/me", headers=a)).json()["profile"]["about"] != "Bee"
    # the account never carries its password, in any form
    assert "password" not in (await client.get("/v1/me", headers=a)).text.lower().replace(
        "has_password", ""
    )
