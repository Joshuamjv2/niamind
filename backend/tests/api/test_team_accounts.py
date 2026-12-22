"""Niamind's own accounts: reserved for everyone else, set up from the Team page without a password in sight."""

import uuid

import httpx
import pytest
from sqlalchemy import select, update

from app.db import SessionLocal
from app.mailer import ConsoleMailer
from app.modules.accounts.models import User
from app.modules.accounts.people import people_by_id
from tests.api.test_circle import person as someone
from tests.api.test_safety import staff
from tests.helpers import code_from, signup_body

pytestmark = pytest.mark.usefixtures("seeded")
URL = "/v1/admin/team/accounts"
NEW = "a whole new passphrase 7"


async def test_nobody_else_can_have_them(client: httpx.AsyncClient) -> None:
    for n, h in enumerate(("niamind_official", "niamind_ug", "n1amind"), 1):
        r = await client.post("/v1/auth/signup", json=signup_body(n, handle=h))
        assert (r.status_code, r.json()["error"]["code"]) == (409, "handle_taken"), h
        r = await client.get(f"/v1/handles/check?h={h}")
        assert r.json()["available"] is False
    r = await client.post("/v1/auth/signup", json=signup_body(4, handle="niamind.ug"))
    assert r.status_code == 422


async def test_the_porch_account_becomes_a_real_one(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    team = await staff(client, 9)
    assert (await client.get(URL, headers=team)).json() == [
        {"handle": "@niamind", "name": "Niamind team", "ready": False}
    ]
    body = {"handle": "@Niamind", "name": "Niamind", "email": "Hello@niamind.com"}
    assert (await client.post(URL, headers=team, json=body)).status_code == 204
    # whoever reads that email chooses the password
    mailer.outbox.clear()
    await client.post("/v1/auth/password/forgot", json={"email": "hello@niamind.com"})
    code = code_from(mailer.outbox[0].body)
    r = await client.post(
        "/v1/auth/password/reset",
        json={"email": "hello@niamind.com", "code": code, "new_password": NEW},
    )
    assert r.status_code == 204, r.text
    r = await client.post("/v1/auth/login", json={"email": "hello@niamind.com", "password": NEW})
    me = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert (await client.get("/v1/me", headers=me)).json()["handle"] == "niamind"
    r = await client.patch("/v1/me/profile", headers=me, json={"bio": "A calmer place."})
    assert r.status_code == 200, r.text
    # once someone can sign in, nobody can move it to another email from here
    r = await client.post(URL, headers=team, json={**body, "email": "thief@example.com"})
    assert (r.status_code, r.json()["error"]["code"]) == (409, "in_use")
    assert (await client.get(URL, headers=team)).json()[0]["ready"] is True


async def test_new_ones_and_what_is_refused(client: httpx.AsyncClient) -> None:
    team = await staff(client, 9)
    a = (await someone(client, 1))[0]
    body = {"handle": "niamind_official", "name": "Niamind", "email": "official@niamind.com"}
    assert (await client.post(URL, headers=a, json=body)).status_code == 404  # the team only
    assert (await client.get(URL, headers=a)).status_code == 404
    assert (await client.post(URL, headers=team, json=body)).status_code == 204
    # a typo in the email can still be put right
    fixed = {**body, "email": "official2@niamind.com"}
    assert (await client.post(URL, headers=team, json=fixed)).status_code == 204
    async with SessionLocal() as db:
        u = await db.scalar(select(User).where(User.handle == "niamind_official"))
        assert u is not None and u.email == "official2@niamind.com" and u.is_staff is False
    bad = {**body, "handle": "someone_else"}
    assert (await client.post(URL, headers=team, json=bad)).status_code == 422
    bad = {**body, "handle": "niamind_ug", "email": "person1@example.com"}
    r = await client.post(URL, headers=team, json=bad)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "email_taken")


async def test_only_our_accounts_can_be_called_niamind(client: httpx.AsyncClient) -> None:
    for name in ("Niamind", "Nia Mind", "N1amind Support"):
        r = await client.post("/v1/auth/signup", json=signup_body(1, display_name=name))
        assert r.status_code == 422, name
        assert r.json()["error"]["details"]["fields"][0]["field"] == "display_name"
    a, aid = await someone(client, 1, "night-owls")
    r = await client.patch("/v1/me/profile", headers=a, json={"display_name": "Niamind Team"})
    assert r.status_code == 422
    r = await client.patch("/v1/me/profile", headers=a, json={"display_name": "Tania Mindaye"})
    assert r.status_code == 200 and r.json()["profile"]["avatar"]["ours"] is False

    # one from before the rule: the team sees them, and they can still change the rest of their profile
    async with SessionLocal() as db:
        await db.execute(
            update(User).where(User.handle == "quiet_fox1").values(display_name="Niamind")
        )
        await db.commit()
    team = await staff(client, 9)
    seen = (await client.get(f"{URL}/pretending", headers=team)).json()
    assert seen == [{"handle": "@quiet_fox1", "name": "Niamind"}]
    r = await client.patch(
        "/v1/me/profile", headers=a, json={"display_name": "Niamind", "bio": "Hi"}
    )
    assert r.status_code == 200

    # ours carry the mark wherever people see them, and nobody can draw it onto their own face
    async with SessionLocal() as db:
        ours = await db.scalar(select(User).where(User.handle == "niamind"))
        assert ours is not None
        people = await people_by_id(db, {ours.id, uuid.UUID(aid)})
    assert people[ours.id].avatar.ours is True and people[uuid.UUID(aid)].avatar.ours is False
    r = await client.patch("/v1/me/profile", headers=a, json={"avatar_drawn": {"ours": "true"}})
    assert r.status_code == 422 or r.json()["profile"]["avatar"]["ours"] is False
