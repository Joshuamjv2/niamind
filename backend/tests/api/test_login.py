import httpx

from tests.helpers import PASSWORD, bearer, signup


async def _login(
    client: httpx.AsyncClient, email: str = "person1@example.com", password: str = PASSWORD
) -> httpx.Response:
    return await client.post("/v1/auth/login", json={"email": email, "password": password})


async def test_login_success_any_email_case(client: httpx.AsyncClient) -> None:
    await signup(client)
    r = await _login(client, "Person1@EXAMPLE.com")
    assert r.status_code == 200
    assert r.json()["user"]["handle"] == "quiet_fox1"
    assert "niamind_refresh=" in r.headers["set-cookie"]
    me = await client.get("/v1/me", headers=bearer(r.json()))
    assert me.status_code == 200


async def test_wrong_password_and_unknown_email_look_identical(client: httpx.AsyncClient) -> None:
    await signup(client)
    wrong = await _login(client, password="wrong password here")
    unknown = await _login(client, email="nobody@example.com")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    assert wrong.json()["error"]["code"] == "invalid_credentials"


async def test_login_locks_after_repeated_failures_even_with_right_password(
    client: httpx.AsyncClient,
) -> None:
    await signup(client)
    for _ in range(5):
        assert (await _login(client, password="wrong password here")).status_code == 401
    r = await _login(client)  # correct, but locked
    assert r.status_code == 429
    assert int(r.headers["retry-after"]) > 0


async def test_success_resets_the_failure_count(client: httpx.AsyncClient) -> None:
    await signup(client)
    for _ in range(4):
        await _login(client, password="wrong password here")
    assert (await _login(client)).status_code == 200
    for _ in range(4):
        assert (await _login(client, password="wrong password here")).status_code == 401


async def test_lockout_is_per_email(client: httpx.AsyncClient) -> None:
    await signup(client, 1)
    await signup(client, 2)
    for _ in range(5):
        await _login(client, password="wrong password here")
    assert (await _login(client, email="person2@example.com")).status_code == 200


async def test_suspended_account_cannot_sign_in_or_use_old_token(client: httpx.AsyncClient) -> None:
    from sqlalchemy import update

    from app.db import SessionLocal
    from app.modules.accounts.models import User

    data = await signup(client)
    async with SessionLocal() as db:
        await db.execute(update(User).values(status="suspended"))
        await db.commit()
    assert (await _login(client)).status_code == 403
    assert (await client.get("/v1/me", headers=bearer(data))).status_code == 403


async def test_pending_deletion_has_its_own_code(client: httpx.AsyncClient) -> None:
    from sqlalchemy import update

    from app.db import SessionLocal
    from app.modules.accounts.models import User

    await signup(client)
    async with SessionLocal() as db:
        await db.execute(update(User).values(status="pending_deletion"))
        await db.commit()
    r = await _login(client)
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "account_pending_deletion"


async def test_protected_routes_need_a_valid_bearer(client: httpx.AsyncClient) -> None:
    r = await client.get("/v1/me")
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "unauthenticated"
    assert r.headers["www-authenticate"] == "Bearer"
    r = await client.get("/v1/me", headers={"Authorization": "Bearer not.a.token"})
    assert r.status_code == 401


async def test_expired_access_token_rejected(client: httpx.AsyncClient) -> None:
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import select

    from app.db import SessionLocal
    from app.modules.accounts.models import User
    from app.security.tokens import create_access_token

    await signup(client)
    async with SessionLocal() as db:
        user = (await db.execute(select(User))).scalar_one()
    old, _ = create_access_token(user.id, 0, now=datetime.now(UTC) - timedelta(hours=1))
    assert (
        await client.get("/v1/me", headers={"Authorization": f"Bearer {old}"})
    ).status_code == 401
