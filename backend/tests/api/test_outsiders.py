"""Everything the API can do, tried by people who have no business in a private space or a private room.

Its secrets carry marks; no answer to any request may contain one, and nothing they do may change anything inside."""

import itertools
import uuid
from collections import defaultdict
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from sqlalchemy import text

from app.db import SessionLocal
from app.main import app
from app.modules.media.storage import LocalStorage
from tests.api.test_circle import friends
from tests.api.test_media import upload as add_photo
from tests.api.test_private import CHOIR, S, choir, me
from tests.api.test_rooms import open_room, person
from tests.helpers import bearer, make_image, signup

pytestmark = pytest.mark.usefixtures("seeded")
Headers = dict[str, str]
MARKS = ("hush-post", "hush-comment", "hush-topic", "hush-said", "hush-note", "hush-mine")


async def ok(r: httpx.Response) -> Any:
    assert r.status_code < 300, r.text
    return r.json() if r.content else None


def requests() -> Iterator[tuple[str, str]]:
    """Every (method, path) there is, but for signing out, accounts and the team's own."""
    skip = ("/v1/auth", "/v1/admin", "/v1/dev", "/v1/me/two-step", "/healthz", "/readyz")
    for path, methods in app.openapi()["paths"].items():
        if not path.startswith(skip):
            for m in methods:
                yield m.upper(), path
    yield from (
        ("GET", p)
        for p in ("/p/spaces/{slug}", "/p/posts/{post_id}", "/p/posts/{post_id}/image.png")
    )


async def counts() -> dict[str, int]:
    tables = ("posts", "comments", "room_messages", "room_notes", "space_keepers")
    async with SessionLocal() as db:
        n = {t: await db.scalar(text(f"select count(*) from {t}")) or 0 for t in tables}  # noqa: S608
        n["in"] = (
            await db.scalar(
                text(
                    "select count(*) from space_members m join spaces s on s.id=m.space_id"
                    " where s.slug='choir-practice'"
                )
            )
            or 0
        )
        n["kept"] = (
            await db.scalar(text("select count(*) from posts where removed_at is null")) or 0
        )
    return n


async def test_no_request_lets_an_outsider_in(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    k, _ = await choir(client)
    photo = await add_photo(client, k, make_image(size=(700, 500)))
    body = {"space_id": "choir-practice", "kind": "words", "text": "hush-post"}
    pid = (
        await ok(await client.post("/v1/posts", headers=k, json={**body, "photos": [photo["id"]]}))
    )["id"]
    cid = (
        await ok(
            await client.post(f"/v1/posts/{pid}/comments", headers=k, json={"text": "hush-comment"})
        )
    )["id"]
    # one private room inside the private space, one in a space the outsiders are in
    host = await person(client, 6, "night-owls")
    rooms = [
        await open_room(client, k, space_id="choir-practice", topic="hush-topic", private=True),
        await open_room(client, host, topic="hush-topic", private=True),
    ]
    said = []
    for h in (k, host):
        said.append(
            (
                await ok(
                    await client.post("/v1/me/room/messages", headers=h, json={"text": "hush-said"})
                )
            )["id"]
        )
        await ok(await client.put(f"/v1/me/room/messages/{said[-1]}/pin", headers=h))
        await ok(await client.post("/v1/me/room/notes", headers=h, json={"text": "hush-note"}))

    # a stranger, a friend of its keeper, someone still waiting for an answer, and someone who left
    who = {n: bearer(await signup(client, n)) for n in (2, 3, 4, 5)}
    for h in (k, *who.values()):
        await client.post("/v1/spaces/night-owls/join", headers=h)
    await friends(client, (k, await me(client, k)), (who[3], await me(client, who[3])))
    await ok(await client.post(f"{S}/ask", headers=who[4], json={"words": "hush-mine"}))
    await ok(await client.post(f"{S}/ask", headers=who[5], json={}))
    left = await me(client, who[5])
    await ok(await client.post(f"{S}/asks", headers=k, json={"people": [left], "yes": True}))
    assert (
        "hush-post" in (await client.get("/v1/feed", headers=who[5])).text
    )  # the marks do show inside
    await ok(await client.post(f"{S}/leave", headers=who[5]))

    keeper = await me(client, k)
    known: dict[str, list[str]] = {
        "slug": ["choir-practice"],
        "space": ["choir-practice"],
        "post_id": [pid],
        "comment_id": [cid],
        "room_id": rooms,
        "msg_id": said,
        "media_id": [photo["id"]],
        "photo_id": [photo["id"]],
        "person_id": [keeper],
        "user_id": [keeper],
        "target": [pid, cid, *said],
        "kind": ["post", "comment", "message"],
        "action": ["remove", "keep"],
        "answer": ["yes", "no"],
        "handle": ["person1"],
    }
    send = {
        "text": "from outside", "space_id": "choir-practice", "kind": "words", "to": [left], "people": [left],
        "yes": True, "title": "Taken over", "minutes": 15, "cap": 5, "on": True, "pinned": True, "handle": "person2",
        "code": "000000", "words": "", "note": "", "reason": "spam", "id": pid, "target": pid,
    }  # fmt: skip
    before = await counts()
    tried, leaks, got = 0, [], []
    answers: dict[str, set[int]] = defaultdict(set)
    for (method, path), (n, h) in itertools.product(list(requests()), who.items()):
        if "/block" in path or path.startswith("/v1/circle/friends"):
            continue  # they'd hide the keeper from themselves, and the rest would prove nothing
        names = [x.split("}")[0].split(":")[0] for x in path.split("{")[1:]]
        for values in itertools.product(*(known.get(x, [str(uuid.uuid4())]) for x in names)):
            url = path.replace(":path}", "}").format(**dict(zip(names, values, strict=True)))
            if method == "GET":
                url += "?q=hush&space=choir-practice"
            r = await client.request(
                method, url, headers=h, **({} if method == "GET" else {"json": send})
            )
            tried += 1
            marks = [m for m in MARKS if m in r.text and not (m == "hush-mine" and n == 4)]
            if marks:
                leaks.append(f"{n} {method} {path}: {marks}")
            answers[f"{method} {path}"].add(r.status_code)
            if r.status_code < 300 and method != "GET" and names:
                got.append(f"{method} {path}")
    # the two that need a body of their own to get past the door
    for h in who.values():
        r = await client.post("/v1/posts", headers=h, json=body)
        assert r.status_code == 403
        for kind, target in (("post", pid), ("comment", cid), *(("message", x) for x in said)):
            r = await client.post(
                "/v1/reports", headers=h, json={"kind": kind, "id": target, "reason": "spam"}
            )
            assert r.status_code == 404, (kind, r.text)
    print(tried, "requests;", "accepted:", sorted(set(got)))
    print("only refused for their shape:", sorted(k for k, v in answers.items() if v == {422}))
    assert not leaks
    after = await counts()
    outside = {"posts", "kept"}  # their own posts elsewhere are fine; nothing may go missing
    assert {t: v for t, v in after.items() if t not in outside} == {
        t: v for t, v in before.items() if t not in outside
    }
    assert after["kept"] >= before["kept"]
    now = (await client.get(S, headers=k)).json()
    assert (now["title"], now["private"], len(now["keepers"])) == (CHOIR["title"], True, 1)
