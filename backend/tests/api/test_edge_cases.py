from datetime import UTC, datetime, timedelta

import httpx
from argon2 import PasswordHasher
from sqlalchemy import select, update

from app.db import SessionLocal
from app.main import app
from app.modules.accounts.models import RefreshToken, User
from app.redis import get_redis
from tests.helpers import PASSWORD, signup


async def test_readiness_is_503_when_redis_is_down(client: httpx.AsyncClient) -> None:
    class Down:
        async def ping(self) -> None:
            raise ConnectionError("redis is down")

    app.dependency_overrides[get_redis] = lambda: Down()
    r = await client.get("/readyz")
    assert r.status_code == 503
    assert r.json() == {"database": "ok", "redis": "down"}


async def test_expired_refresh_token_is_rejected(client: httpx.AsyncClient) -> None:
    await signup(client)
    async with SessionLocal() as db:
        await db.execute(
            update(RefreshToken).values(expires_at=datetime.now(UTC) - timedelta(days=1))
        )
        await db.commit()
    assert (await client.post("/v1/auth/refresh")).status_code == 401


async def test_refresh_is_refused_for_suspended_accounts(client: httpx.AsyncClient) -> None:
    await signup(client)
    async with SessionLocal() as db:
        await db.execute(update(User).values(status="banned"))
        await db.commit()
    assert (await client.post("/v1/auth/refresh")).status_code == 403


async def test_old_password_hash_is_upgraded_on_login(client: httpx.AsyncClient) -> None:
    await signup(client)
    weak = PasswordHasher(time_cost=2, memory_cost=1024, parallelism=1).hash(PASSWORD)
    async with SessionLocal() as db:
        await db.execute(update(User).values(password_hash=weak))
        await db.commit()
    assert (
        await client.post(
            "/v1/auth/login", json={"email": "person1@example.com", "password": PASSWORD}
        )
    ).status_code == 200
    async with SessionLocal() as db:
        new_hash = (await db.execute(select(User.password_hash))).scalar_one()
    assert new_hash is not None
    assert new_hash != weak
    assert "t=1" in new_hash


async def test_malformed_json_and_wrong_types_use_the_error_shape(
    client: httpx.AsyncClient,
) -> None:
    r = await client.post(
        "/v1/auth/login", content=b"{nope", headers={"content-type": "application/json"}
    )
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "validation_error"
    r = await client.post("/v1/auth/login", json={"email": 5, "password": ["x"]})
    assert r.status_code == 422


async def test_wrong_method_uses_the_error_shape(client: httpx.AsyncClient) -> None:
    r = await client.get("/v1/auth/login")
    assert r.status_code == 405
    assert r.json()["error"]["code"] == "method_not_allowed"


async def test_cors_allows_the_frontend_origin_with_credentials(client: httpx.AsyncClient) -> None:
    r = await client.options(
        "/v1/auth/login",
        headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST"},
    )
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert r.headers["access-control-allow-credentials"] == "true"
    other = await client.options(
        "/v1/auth/login",
        headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert "access-control-allow-origin" not in other.headers
