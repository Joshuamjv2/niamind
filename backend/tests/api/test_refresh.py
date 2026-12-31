from datetime import timedelta

import httpx
from sqlalchemy import select, update

from app.db import SessionLocal
from app.modules.accounts.models import RefreshToken
from tests.helpers import bearer, signup

COOKIE = "niamind_refresh"


def _cookie(client: httpx.AsyncClient) -> str:
    value = client.cookies.get(COOKIE, path="/v1/auth")
    assert value
    return value


async def test_refresh_rotates_the_token_and_returns_a_new_access_token(
    client: httpx.AsyncClient,
) -> None:
    first = await signup(client)
    old = _cookie(client)
    r = await client.post("/v1/auth/refresh")
    assert r.status_code == 200
    assert r.json()["access_token"] != first["access_token"]
    assert _cookie(client) != old
    assert (await client.get("/v1/me", headers=bearer(r.json()))).status_code == 200


async def test_refresh_without_cookie_is_401(client: httpx.AsyncClient) -> None:
    r = await client.post("/v1/auth/refresh")
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthenticated"


async def test_reusing_a_spent_refresh_token_revokes_the_whole_family(
    client: httpx.AsyncClient,
) -> None:
    await signup(client)
    stolen = _cookie(client)
    ok = await client.post("/v1/auth/refresh")  # the real owner rotates
    assert ok.status_code == 200
    newest = _cookie(client)
    await _a_while_later()

    client.cookies.clear()
    client.cookies.set(COOKIE, stolen, path="/v1/auth")
    replay = await client.post("/v1/auth/refresh")  # the thief tries the old one
    assert replay.status_code == 401

    client.cookies.clear()
    client.cookies.set(COOKIE, newest, path="/v1/auth")
    after = await client.post("/v1/auth/refresh")  # the owner's newest token is dead too
    assert after.status_code == 401

    async with SessionLocal() as db:
        rows = (await db.execute(select(RefreshToken))).scalars().all()
        assert rows and all(row.revoked_at is not None for row in rows)


async def _a_while_later() -> None:
    async with SessionLocal() as db:
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.revoked_at.is_not(None))
            .values(revoked_at=RefreshToken.revoked_at - timedelta(minutes=2))
        )
        await db.commit()


async def test_a_lost_answer_does_not_sign_anyone_out(client: httpx.AsyncClient) -> None:
    await signup(client)
    old = _cookie(client)
    for _ in range(3):  # the new token never reached the phone, so it comes with the old one again
        client.cookies.clear()
        client.cookies.set(COOKIE, old, path="/v1/auth")
        r = await client.post("/v1/auth/refresh")
        assert r.status_code == 200
        client.cookies.delete(COOKIE, path="/v1/auth", domain="")
    devices = await client.get("/v1/auth/sessions", headers=bearer(r.json()))
    assert len(devices.json()) == 1  # still one phone
    assert (await client.post("/v1/auth/refresh")).status_code == 200  # and it goes on from there

    # but not once they've signed out
    last = _cookie(client)
    await client.post("/v1/auth/refresh")
    assert (await client.post("/v1/auth/logout")).status_code == 204
    client.cookies.set(COOKIE, last, path="/v1/auth")
    assert (await client.post("/v1/auth/refresh")).status_code == 401


async def test_logout_revokes_and_clears_cookie(client: httpx.AsyncClient) -> None:
    await signup(client)
    raw = _cookie(client)
    r = await client.post("/v1/auth/logout")
    assert r.status_code == 204
    assert "niamind_refresh=" in r.headers["set-cookie"]
    assert "Max-Age=0" in r.headers["set-cookie"] or "expires" in r.headers["set-cookie"].lower()
    client.cookies.set(COOKIE, raw, path="/v1/auth")
    assert (await client.post("/v1/auth/refresh")).status_code == 401


async def test_logout_without_session_is_fine(client: httpx.AsyncClient) -> None:
    assert (await client.post("/v1/auth/logout")).status_code == 204


async def test_logout_all_kills_other_devices_and_access_tokens(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    other_raw = _cookie(client)
    await client.post(
        "/v1/auth/login", json={"email": "person1@example.com", "password": "correct horse battery"}
    )
    me = await client.get("/v1/me", headers=bearer(data))
    assert me.status_code == 200
    r = await client.post("/v1/auth/logout-all", headers=bearer(data))
    assert r.status_code == 204
    assert (
        await client.get("/v1/me", headers=bearer(data))
    ).status_code == 401  # access token dead at once
    client.cookies.set(COOKIE, other_raw, path="/v1/auth")
    assert (await client.post("/v1/auth/refresh")).status_code == 401


async def test_two_devices_have_independent_families(client: httpx.AsyncClient) -> None:
    await signup(client)
    a = _cookie(client)
    client.cookies.clear()
    await client.post(
        "/v1/auth/login", json={"email": "person1@example.com", "password": "correct horse battery"}
    )
    client.cookies.clear()
    client.cookies.set(COOKIE, a, path="/v1/auth")
    assert (await client.post("/v1/auth/refresh")).status_code == 200
