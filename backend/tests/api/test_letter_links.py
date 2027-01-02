"""A letter to someone who isn't here yet: open it from a link, join, and you're friends."""

import re
import uuid
from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select, update

from app.db import SessionLocal
from app.mailer import Mail, Mailer
from app.modules.accounts.models import User
from app.modules.circle import links
from app.modules.circle.models import LetterLink, NoLetters
from app.modules.updates.models import Update
from tests.api.test_private import me
from tests.api.test_safety import staff
from tests.helpers import bearer, signup

Headers = dict[str, str]
WORDS = "I passed that rolex place today."


@pytest.fixture
async def amara(client: httpx.AsyncClient) -> Headers:
    return bearer(await signup(client, 1, display_name="Amara Nakato"))


async def seal(client: httpx.AsyncClient, h: Headers, **over: Any) -> dict[str, Any]:
    r = await client.post(
        "/v1/letter-links", headers=h, json={"name": "Jackson", "body": WORDS, **over}
    )
    assert r.status_code == 201, r.text
    out: dict[str, Any] = r.json()
    out["code"] = out["url"].rsplit("/", 1)[1]
    return out


async def left(client: httpx.AsyncClient, h: Headers) -> int:
    return int((await client.get("/v1/me/stamps", headers=h)).json()["left"])


async def claim(client: httpx.AsyncClient, h: Headers, code: str) -> httpx.Response:
    return await client.post(f"/v1/open-letters/{code}/claim", headers=h)


async def test_from_a_link_to_friends(client: httpx.AsyncClient, amara: Headers) -> None:
    link = await seal(client, amara)
    assert len(link["code"]) >= 32 and await left(client, amara) == 9

    # the preview says who wrote, not what, and doesn't open it
    page = await client.get(f"/p/letters/{link['code']}")
    assert "Amara wrote you a letter" in page.text and WORDS not in page.text
    assert "Nakato" not in page.text and "noindex" in page.text
    assert page.headers["referrer-policy"] == "no-referrer"
    assert page.headers["cache-control"] == "no-store"
    async with SessionLocal() as db:
        assert await db.scalar(select(LetterLink.opened_at)) is None

    # no account needed, more than once
    for _ in range(2):
        r = await client.post(f"/v1/open-letters/{link['code']}")
        assert r.json()["body"] == WORDS and r.json()["writer"] == "Amara"
        assert await me(client, amara) not in r.text

    jackson = bearer(await signup(client, 2, display_name="Jackson Okello"))
    a, j = await me(client, amara), await me(client, jackson)
    r = await claim(client, jackson, link["code"])
    assert r.json() == {"to": a, "space": None}
    assert (await claim(client, jackson, link["code"])).json() == {
        "to": a,
        "space": None,
    }  # another phone
    assert await left(client, amara) == 9  # still the one stamp
    (first,) = (await client.get("/v1/letters", headers=jackson)).json()
    assert first["body"] == WORDS and first["opened"] is True

    # nobody else can join from it, and the page is done
    other = bearer(await signup(client, 3))
    assert (await claim(client, other, link["code"])).status_code == 404
    assert (await client.post(f"/v1/open-letters/{link['code']}")).status_code == 404
    assert (await client.get(f"/p/letters/{link['code']}")).status_code == 404

    # friends straight away: nobody has to say yes, and she hears about it once
    hers = (await client.get("/v1/circle", headers=amara)).json()
    assert [p["id"] for p in hers["friends"]] == [j] and hers["requests"] == []
    his = (await client.get("/v1/circle", headers=jackson)).json()
    assert [p["id"] for p in his["friends"]] == [a] and his["asked"] == []
    async with SessionLocal() as db:
        (told,) = await db.scalars(select(Update).where(Update.user_id == uuid.UUID(a)))
        assert told.kind == "friend_yes" and told.data["letter"] == "link"

    # he writes back like to any friend, with no space in common
    reply = {"to": a, "body": "It was good to hear from you."}
    r = await client.post("/v1/letters", headers=jackson, json=reply)
    assert r.status_code == 201 and r.json()["held"] is False
    assert (await client.get(f"/v1/people/{a}", headers=jackson)).json()["relation"] == "friends"


async def test_unfriending_lasts(client: httpx.AsyncClient, amara: Headers) -> None:
    link = await seal(client, amara)
    stranger = bearer(await signup(client, 2))
    a, s = await me(client, amara), await me(client, stranger)
    await claim(client, stranger, link["code"])
    r = await client.delete(f"/v1/circle/friends/{s}", headers=amara)
    assert r.status_code == 204, r.text
    await claim(client, stranger, link["code"])  # the same link doesn't bring them back
    assert (await client.get("/v1/circle", headers=amara)).json()["friends"] == []
    r = await client.post("/v1/letters", headers=stranger, json={"to": a, "body": "hello"})
    assert r.json()["error"]["code"] == "not_friends"
    assert (await claim(client, amara, link["code"])).status_code in (404, 409)


async def test_taking_it_back_and_the_end(client: httpx.AsyncClient, amara: Headers) -> None:
    unopened, opened, old = [await seal(client, amara) for _ in range(3)]
    await client.post(f"/v1/open-letters/{opened['code']}")
    assert await left(client, amara) == 7
    other = bearer(await signup(client, 2))
    url = f"/v1/letter-links/{unopened['id']}"
    assert (await client.delete(url, headers=other)).status_code == 404
    for x in (unopened, opened):
        r = await client.delete(f"/v1/letter-links/{x['id']}", headers=amara)
        assert r.status_code == 204
        assert (await client.post(f"/v1/open-letters/{x['code']}")).status_code == 404
    assert await left(client, amara) == 8  # only the unopened one's stamp comes back
    async with SessionLocal() as db:
        assert await db.scalar(select(LetterLink.body).where(LetterLink.id == opened["id"])) == ""
        await db.execute(update(LetterLink).values(expires_at=func.now() - timedelta(days=1)))
        await db.commit()
    assert (await client.get(f"/p/letters/{old['code']}")).status_code == 404
    assert (await client.get("/v1/letter-links", headers=amara)).json() == []
    async with SessionLocal() as db:
        assert await links.sweep(db) == 2


async def test_her_links_stop_with_her(client: httpx.AsyncClient, amara: Headers) -> None:
    link = await seal(client, amara)
    async with SessionLocal() as db:
        await db.execute(update(User).where(User.handle == "quiet_fox1").values(status="suspended"))
        await db.commit()
    assert (await client.post(f"/v1/open-letters/{link['code']}")).status_code == 404


async def test_by_email_once(client: httpx.AsyncClient, amara: Headers, mailer: Mailer) -> None:
    link = await seal(client, amara)
    before = len(mailer.outbox)  # type: ignore[attr-defined]
    url = f"/v1/letter-links/{link['id']}/email"
    r = await client.post(url, headers=amara, json={"email": "Jackson@Example.com"})
    assert r.status_code == 204
    (mail,) = mailer.outbox[before:]  # type: ignore[attr-defined]
    assert isinstance(mail, Mail) and mail.subject == "Amara wrote you a letter"
    assert link["url"] in mail.body and WORDS not in mail.body + (mail.html or "")
    r = await client.post(url, headers=amara, json={"email": "jackson@example.com"})
    assert r.json()["error"]["code"] == "emailed_already"
    async with SessionLocal() as db:  # the address isn't kept anywhere
        row = await db.scalar(select(LetterLink))
        assert row and "ackson@" not in str(vars(row))

    # "Don't email me again": looking at the page does nothing, the button does
    stop = "/p" + re.sub(r"^https?://[^/]+", "", mail.unsubscribe or "")
    assert (await client.get(stop)).status_code == 200
    async with SessionLocal() as db:
        assert await db.scalar(select(func.count(NoLetters.mark))) == 0
    assert (await client.post(stop)).status_code == 200
    again = await seal(client, amara)
    r = await client.post(
        f"/v1/letter-links/{again['id']}/email",
        headers=amara,
        json={"email": "jackson@example.com"},
    )
    assert r.status_code == 204  # she isn't told
    assert len(mailer.outbox) == before + 1  # type: ignore[attr-defined]


async def test_reporting_without_an_account(client: httpx.AsyncClient, amara: Headers) -> None:
    link = await seal(client, amara, body="Something unkind")
    url = f"/v1/open-letters/{link['code']}/report"
    for _ in range(2):
        r = await client.post(url, json={"reason": "unkind", "note": "please look"})
        assert r.status_code == 204
    team = await staff(client, 5)
    (seen,) = (await client.get("/v1/admin/reports", headers=team)).json()
    assert seen["excerpt"] == "Something unkind" and seen["count"] == 1
    r = await client.post(f"/v1/admin/reports/letter/{seen['id']}/remove", headers=team)
    assert r.status_code == 204, r.text
    assert (await client.post(f"/v1/open-letters/{link['code']}")).status_code == 404


async def test_no_stamps(client: httpx.AsyncClient) -> None:
    b = bearer(await signup(client, 2))
    for _ in range(10):
        await seal(client, b)
    r = await client.post("/v1/letter-links", headers=b, json={"name": "J", "body": "hi"})
    assert r.json()["error"]["code"] == "no_stamps"


async def test_it_can_invite_to_a_space(
    client: httpx.AsyncClient, amara: Headers, seeded: None
) -> None:
    body = {"name": "Jackson", "body": WORDS, "space": "night-owls"}
    r = await client.post("/v1/letter-links", headers=amara, json=body)
    assert r.status_code == 403  # only one you're in
    await client.post("/v1/spaces/night-owls/join", headers=amara, json={"agree_rules": True})
    link = await seal(client, amara, space="night-owls")
    r = await client.post(f"/v1/open-letters/{link['code']}")
    assert r.json()["space"] == "Night owls"
    jackson = bearer(await signup(client, 2, display_name="Jackson Okello"))
    assert (await claim(client, jackson, link["code"])).json()["space"] == "night-owls"
