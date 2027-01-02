import httpx
import pytest

from app.mailer import ConsoleMailer
from tests.helpers import bearer, code_from, signup


async def test_verify_email_flow(client: httpx.AsyncClient, mailer: ConsoleMailer) -> None:
    data = await signup(client, confirmed=False)
    code = code_from(mailer.outbox[0].body)
    bad = await client.post(
        "/v1/auth/email/verify",
        headers=bearer(data),
        json={"code": "000000" if code != "000000" else "111111"},
    )
    assert bad.status_code == 400
    r = await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": code})
    assert r.status_code == 200
    assert r.json()["email_verified"] is True
    assert (await client.get("/v1/me", headers=bearer(data))).json()["email_verified"] is True


async def test_resend_code(client: httpx.AsyncClient, mailer: ConsoleMailer) -> None:
    data = await signup(client, confirmed=False)
    r = await client.post("/v1/auth/email/send-code", headers=bearer(data))
    assert r.status_code == 202
    assert len(mailer.outbox) == 2
    code = code_from(mailer.outbox[-1].body)
    assert (
        await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": code})
    ).status_code == 200


async def test_resend_after_verified_sends_nothing(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    data = await signup(client, confirmed=False)
    code = code_from(mailer.outbox[0].body)
    await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": code})
    mailer.outbox.clear()
    assert (await client.post("/v1/auth/email/send-code", headers=bearer(data))).status_code == 202
    assert mailer.outbox == []


async def test_code_must_be_six_digits(client: httpx.AsyncClient) -> None:
    data = await signup(client, confirmed=False)
    r = await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": "12ab56"})
    assert r.status_code == 422


async def test_verification_requires_sign_in(client: httpx.AsyncClient) -> None:
    assert (await client.post("/v1/auth/email/verify", json={"code": "123456"})).status_code == 401


SPACE = {
    "title": "Bakers",
    "about": "Bread, cakes and slow Sunday mornings in the kitchen.",
    "colour": "#FBD8C4",
}


@pytest.mark.usefixtures("seeded")
async def test_only_an_email_to_someone_else_needs_a_confirmed_one(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    other = (await signup(client, 2))["user"]["id"]
    me = bearer(await signup(client, 1, confirmed=False))
    assert (await client.post("/v1/spaces/night-owls/join", headers=me)).status_code == 200
    post = {"space_id": "night-owls", "kind": "words", "text": "Still up"}
    made = await client.post("/v1/posts", headers=me, json=post)
    assert made.status_code == 201, made.text
    on_it = f"/v1/posts/{made.json()['id']}/comments"
    assert (await client.post(on_it, headers=me, json={"text": "hi"})).status_code == 201
    assert (await client.post("/v1/spaces", headers=me, json=SPACE)).status_code == 201
    r = await client.post("/v1/letters", headers=me, json={"to": other, "body": "Dear you"})
    assert r.json()["error"]["code"] == "not_friends"  # the usual answer, nothing about their email
    link = await client.post("/v1/letter-links", headers=me, json={"name": "J", "body": "hi"})
    assert link.status_code == 201, link.text

    mail_it = f"/v1/letter-links/{link.json()['id']}/email"
    to = {"email": "someone@example.com"}
    r = await client.post(mail_it, headers=me, json=to)
    assert (r.status_code, r.json()["error"]["code"]) == (403, "confirm_email")
    await client.post("/v1/auth/email/send-code", headers=me)
    code = code_from(mailer.outbox[-1].body)
    await client.post("/v1/auth/email/verify", headers=me, json={"code": code})
    assert (await client.post(mail_it, headers=me, json=to)).status_code == 204


async def test_asking_again_uses_the_code_already_on_its_way(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    me = bearer(await signup(client, confirmed=False))
    url = "/v1/auth/email/send-code"
    assert (await client.post(f"{url}?if_needed=true", headers=me)).status_code == 202
    assert len(mailer.outbox) == 1
    for _ in range(5):  # guessed away: it's no use any more
        await client.post("/v1/auth/email/verify", headers=me, json={"code": "000000"})
    await client.post(f"{url}?if_needed=true", headers=me)
    assert len(mailer.outbox) == 2


async def test_a_mistyped_address_can_be_put_right(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    await signup(client, 2)
    me = bearer(await signup(client, 1, confirmed=False))
    old = code_from(mailer.outbox[-1].body)
    url = "/v1/auth/email/correct"
    r = await client.post(url, headers=me, json={"email": "person2@example.com"})
    assert r.json()["error"]["code"] == "email_taken"
    assert (await client.post(url, headers=me, json={"email": "nope"})).status_code == 422
    r = await client.post(url, headers=me, json={"email": "Real@Example.com"})
    assert (r.json()["email"], r.json()["email_verified"]) == ("real@example.com", False)
    assert mailer.outbox[-1].to == "real@example.com"
    code = code_from(mailer.outbox[-1].body)
    if old != code:
        r = await client.post("/v1/auth/email/verify", headers=me, json={"code": old})
        assert r.status_code == 400
    r = await client.post("/v1/auth/email/verify", headers=me, json={"code": code})
    assert r.json()["email_verified"] is True
    # confirmed: it can't be swapped this way any more
    r = await client.post(url, headers=me, json={"email": "other@example.com"})
    assert r.json()["error"]["code"] == "already_confirmed"


async def test_only_empty_unconfirmed_accounts_go_after_30_days(client: httpx.AsyncClient) -> None:
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import select, text

    from app.db import SessionLocal
    from app.modules.accounts.models import User
    from app.modules.safety.removal import sweep_unconfirmed
    from tests.api.test_journal import page

    async def join(n: int, *, confirmed: bool = False) -> dict[str, str]:
        return bearer(await signup(client, n, confirmed=confirmed))

    await join(1)  # empty and unused: goes
    await join(2, confirmed=True)
    writer = await join(3)
    entry = {"entries": [page("p1", "Dear me")]}
    assert (await client.put("/v1/journal/entries", headers=writer, json=entry)).status_code == 200
    await join(4)  # still opens the app
    async with SessionLocal() as db:
        old = datetime.now(UTC) - timedelta(days=31)
        await db.execute(text("update users set created_at = :t"), {"t": old})
        await db.execute(
            text(
                "update refresh_tokens set created_at = :t where user_id not in"
                " (select id from users where email like 'person4%')"
            ),
            {"t": old},
        )
        await db.commit()
        await join(5)  # new today
        assert await sweep_unconfirmed(db) == 1
        left = {e.split("@")[0] for e in await db.scalars(select(User.email))}
    assert {f"person{n}" for n in (2, 3, 4, 5)} <= left and "person1" not in left
