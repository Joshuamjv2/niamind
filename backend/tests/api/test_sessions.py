"""Where you're signed in, signing out one of them, and the email about a sign-in somewhere new."""

from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy import update

from app.db import SessionLocal
from app.mailer import ConsoleMailer
from app.main import app
from app.modules.accounts.models import KnownDevice, User
from tests.helpers import PASSWORD, bearer, code_from, signup

WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36"
IPHONE = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile/15E Safari/604.1"
)
NEW = "New sign-in to your Niamind account"


@pytest.fixture
async def phone(client: httpx.AsyncClient) -> AsyncIterator[httpx.AsyncClient]:
    """The same person's phone: its own cookies. (`client` is their computer.)"""
    client.headers["user-agent"] = WINDOWS
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport, base_url="http://test", headers={"user-agent": IPHONE}
    ) as c:
        yield c


async def login(c: httpx.AsyncClient, password: str = PASSWORD) -> dict[str, Any]:
    body = {"email": "person1@example.com", "password": password}
    r = await c.post("/v1/auth/login", json=body)
    assert r.status_code == 200, r.text
    return dict(r.json())


def told(mailer: ConsoleMailer) -> int:
    return sum(m.subject == NEW for m in mailer.outbox)


async def test_a_new_device_gets_one_email(
    client: httpx.AsyncClient, phone: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    await signup(client, 1)
    await login(client)
    assert told(mailer) == 0  # signing up, and the same browser again
    await login(phone)
    assert told(mailer) == 1
    mail = mailer.outbox[-1]
    assert "Safari on iPhone" in mail.body and "https://app.test/auth/forgot" in mail.body
    await phone.post("/v1/auth/logout")
    await login(phone)
    assert told(mailer) == 1  # known now


async def test_nobody_is_emailed_the_day_this_begins(
    client: httpx.AsyncClient, phone: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    await signup(client, 1)
    async with SessionLocal() as db:  # someone from before we kept track
        await db.execute(update(User).values(devices_since=None))
        await db.execute(KnownDevice.__table__.delete())  # type: ignore[attr-defined]
        await db.commit()
    await login(phone)
    assert told(mailer) == 0
    # the computer was signed in all along: renewing its session makes it known, quietly
    assert (await client.post("/v1/auth/refresh")).status_code == 200
    await login(client)
    assert told(mailer) == 0


async def test_the_list_and_signing_one_out(
    client: httpx.AsyncClient, phone: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    await signup(client, 1)
    pc = await login(client)  # twice on the computer is still one line
    ph = await login(phone)
    rows = (await client.get("/v1/auth/sessions", headers=bearer(pc))).json()
    assert [(r["name"], r["kind"], r["here"]) for r in rows] == [
        ("Chrome on Windows", "computer", True),
        ("Safari on iPhone", "phone", False),
    ]
    url = f"/v1/auth/sessions/{rows[1]['id']}"
    assert (await client.delete(url, headers=bearer(pc))).status_code == 204
    # the phone stops at once, and can't renew; the computer renews and carries on
    assert (await phone.get("/v1/me", headers=bearer(ph))).status_code == 401
    assert (await phone.post("/v1/auth/refresh")).status_code == 401
    pc = (await client.post("/v1/auth/refresh")).json()
    assert len((await client.get("/v1/auth/sessions", headers=bearer(pc))).json()) == 1
    assert (await client.delete(url, headers=bearer(pc))).status_code == 404
    # signing in there again is news
    await login(phone)
    assert told(mailer) == 2


async def test_everywhere_else(client: httpx.AsyncClient, phone: httpx.AsyncClient) -> None:
    await signup(client, 1)
    ph = await login(phone)
    r = await phone.post("/v1/auth/sessions/end-others", headers=bearer(ph))
    assert r.status_code == 204
    assert (await client.post("/v1/auth/refresh")).status_code == 401
    assert (await phone.post("/v1/auth/refresh")).status_code == 200


async def test_you_only_see_and_end_your_own(
    client: httpx.AsyncClient, phone: httpx.AsyncClient
) -> None:
    a = await signup(client, 1)
    b = await signup(phone, 2)
    (mine,) = (await phone.get("/v1/auth/sessions", headers=bearer(b))).json()
    r = await client.delete(f"/v1/auth/sessions/{mine['id']}", headers=bearer(a))
    assert r.status_code == 404
    assert (await phone.post("/v1/auth/refresh")).status_code == 200


async def test_after_a_reset_only_that_browser_is_known(
    client: httpx.AsyncClient, phone: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    await signup(client, 1)
    await login(phone)  # say this was a thief
    assert told(mailer) == 1
    await client.post("/v1/auth/password/forgot", json={"email": "person1@example.com"})
    code = code_from(mailer.outbox[-1].body)
    new = "another good passphrase"
    body = {"email": "person1@example.com", "code": code, "new_password": new}
    assert (await client.post("/v1/auth/password/reset", json=body)).status_code == 204
    await login(client, new)
    assert told(mailer) == 1  # they just proved it's them
    await login(phone, new)
    assert told(mailer) == 2


async def test_one_phone_signed_in_twice_goes_together(
    client: httpx.AsyncClient, phone: httpx.AsyncClient
) -> None:
    pc = await signup(client, 1)
    await login(phone)
    phone.cookies.clear()  # its Home Screen app, or after clearing Safari
    await login(phone)
    rows = (await client.get("/v1/auth/sessions", headers=bearer(pc))).json()
    ids = [r["id"] for r in rows if not r["here"]]
    assert len(ids) == 2
    r = await client.post("/v1/auth/sessions/end", headers=bearer(pc), json={"ids": ids})
    assert r.status_code == 204
    pc = (await client.post("/v1/auth/refresh")).json()
    assert len((await client.get("/v1/auth/sessions", headers=bearer(pc))).json()) == 1
