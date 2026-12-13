import httpx

from app.mailer import ConsoleMailer
from tests.helpers import bearer, code_from, signup


async def test_verify_email_flow(client: httpx.AsyncClient, mailer: ConsoleMailer) -> None:
    data = await signup(client)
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
    data = await signup(client)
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
    data = await signup(client)
    code = code_from(mailer.outbox[0].body)
    await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": code})
    mailer.outbox.clear()
    assert (await client.post("/v1/auth/email/send-code", headers=bearer(data))).status_code == 202
    assert mailer.outbox == []


async def test_code_must_be_six_digits(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    r = await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": "12ab56"})
    assert r.status_code == 422


async def test_verification_requires_sign_in(client: httpx.AsyncClient) -> None:
    assert (await client.post("/v1/auth/email/verify", json={"code": "123456"})).status_code == 401
