import asyncio

import httpx

from app.mailer import ConsoleMailer
from tests.helpers import PASSWORD, bearer, code_from, signup

NEW = "a brand new passphrase"


async def test_change_password(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    r = await client.post(
        "/v1/auth/password/change",
        headers=bearer(data),
        json={"current_password": PASSWORD, "new_password": NEW},
    )
    assert r.status_code == 200
    # the old access token is dead, the new one works, and so does signing in with the new password
    assert (await client.get("/v1/me", headers=bearer(data))).status_code == 401
    assert (await client.get("/v1/me", headers=bearer(r.json()))).status_code == 200
    assert (
        await client.post(
            "/v1/auth/login", json={"email": "person1@example.com", "password": PASSWORD}
        )
    ).status_code == 401
    assert (
        await client.post("/v1/auth/login", json={"email": "person1@example.com", "password": NEW})
    ).status_code == 200


async def test_change_password_needs_the_current_one(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    r = await client.post(
        "/v1/auth/password/change",
        headers=bearer(data),
        json={"current_password": "not my password", "new_password": NEW},
    )
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "invalid_credentials"


async def test_change_password_applies_the_policy(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    r = await client.post(
        "/v1/auth/password/change",
        headers=bearer(data),
        json={"current_password": PASSWORD, "new_password": "short"},
    )
    assert r.status_code == 422


async def test_forgot_and_reset_flow(client: httpx.AsyncClient, mailer: ConsoleMailer) -> None:
    data = await signup(client)
    mailer.outbox.clear()
    r = await client.post("/v1/auth/password/forgot", json={"email": "Person1@example.com"})
    assert r.status_code == 202
    assert len(mailer.outbox) == 1
    code = code_from(mailer.outbox[0].body)
    r = await client.post(
        "/v1/auth/password/reset",
        json={"email": "person1@example.com", "code": code, "new_password": NEW},
    )
    assert r.status_code == 204
    assert (
        await client.get("/v1/me", headers=bearer(data))
    ).status_code == 401  # signed out everywhere
    assert (
        await client.post("/v1/auth/login", json={"email": "person1@example.com", "password": NEW})
    ).status_code == 200
    # a code works once
    again = await client.post(
        "/v1/auth/password/reset",
        json={"email": "person1@example.com", "code": code, "new_password": "another good one!"},
    )
    assert again.status_code == 400


async def test_forgot_looks_the_same_for_unknown_email_and_sends_nothing(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    known = await client.post("/v1/auth/password/forgot", json={"email": "nobody@example.com"})
    assert known.status_code == 202
    assert mailer.outbox == []
    await signup(client)
    mailer.outbox.clear()
    real = await client.post("/v1/auth/password/forgot", json={"email": "person1@example.com"})
    assert real.status_code == 202
    assert real.json() == known.json()


async def test_wrong_code_five_times_locks_the_code(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    await signup(client)
    mailer.outbox.clear()
    await client.post("/v1/auth/password/forgot", json={"email": "person1@example.com"})
    good = code_from(mailer.outbox[0].body)
    bad = "000000" if good != "000000" else "111111"
    body = {"email": "person1@example.com", "code": bad, "new_password": NEW}
    for _ in range(5):
        assert (await client.post("/v1/auth/password/reset", json=body)).status_code == 400
    body["code"] = good  # the right code no longer works: ask for a new one
    assert (await client.post("/v1/auth/password/reset", json=body)).status_code == 400
    await client.post("/v1/auth/password/forgot", json={"email": "person1@example.com"})
    fresh = code_from(mailer.outbox[-1].body)
    body["code"] = fresh
    assert (await client.post("/v1/auth/password/reset", json=body)).status_code == 204


async def test_new_code_replaces_the_old_one(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    await signup(client)
    mailer.outbox.clear()
    await client.post("/v1/auth/password/forgot", json={"email": "person1@example.com"})
    first = code_from(mailer.outbox[0].body)
    await client.post("/v1/auth/password/forgot", json={"email": "person1@example.com"})
    second = code_from(mailer.outbox[1].body)
    if first != second:
        r = await client.post(
            "/v1/auth/password/reset",
            json={"email": "person1@example.com", "code": first, "new_password": NEW},
        )
        assert r.status_code == 400


async def test_reset_for_unknown_email_is_a_plain_400(client: httpx.AsyncClient) -> None:
    r = await client.post(
        "/v1/auth/password/reset",
        json={"email": "nobody@example.com", "code": "123456", "new_password": NEW},
    )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "code_invalid"


async def test_forgot_is_rate_limited(client: httpx.AsyncClient) -> None:
    for _ in range(5):
        assert (
            await client.post("/v1/auth/password/forgot", json={"email": "x@example.com"})
        ).status_code == 202
    assert (
        await client.post("/v1/auth/password/forgot", json={"email": "x@example.com"})
    ).status_code == 429


async def test_asking_for_a_code_twice_in_the_same_instant(client: httpx.AsyncClient) -> None:
    await signup(client)
    ask = {"email": "person1@example.com"}
    got = await asyncio.gather(
        *(client.post("/v1/auth/password/forgot", json=ask) for _ in range(4))
    )
    assert [r.status_code for r in got] == [202] * 4
