"""Test setup. Needs a PostgreSQL database (TEST_DATABASE_URL) and nothing else: Redis is faked in memory.

The schema is built with the real Alembic migrations, so every test run also checks that they work.
"""

import asyncio
import os
import subprocess
import sys
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+asyncpg://niamind:niamind@localhost:5432/niamind_test"
)


def _ec_private_key_pem() -> str:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP256R1())
    return key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ).decode()


os.environ.update(
    GOOGLE_CLIENT_ID="test-google-client.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET="test-google-secret",
    APPLE_CLIENT_ID="com.niamind.web",
    APPLE_TEAM_ID="TEAM123456",
    APPLE_KEY_ID="KEY1234567",
    APPLE_PRIVATE_KEY=_ec_private_key_pem(),
    PUBLIC_API_URL="https://api.test",
    FRONTEND_URL="https://app.test",
    APP_ENV="test",
    DATABASE_URL=TEST_DATABASE_URL,
    SECRET_KEY="test-secret-key-test-secret-key-test-secret",
    ARGON2_MEMORY_KIB="1024",  # cheap hashing keeps the suite fast
    ARGON2_TIME_COST="1",
    EMAIL_BACKEND="console",
    COOKIE_SECURE="false",
    LOG_LEVEL="WARNING",
    SPACE_PEOPLE="1",  # new spaces open at once; test_gathering.py is about the waiting
    TEAM_TWO_STEP="false",  # test_two_step.py turns it on
)

import fakeredis  # noqa: E402
import httpx  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app import live  # noqa: E402
from app.db import SessionLocal, engine  # noqa: E402
from app.mailer import ConsoleMailer, get_mailer  # noqa: E402
from app.main import app  # noqa: E402
from app.modules.media import storage as storage_module  # noqa: E402
from app.modules.media.storage import LocalStorage  # noqa: E402
from app.redis import get_redis  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
TABLES = "users, profiles, consents, auth_challenges, refresh_tokens, media, spaces, space_members, posts, post_hearts, comments, comment_hearts, rooms, room_hosts, room_members, room_messages, room_notes, room_line, room_going, friend_requests, friendships, letters, problems, team_actions"


async def _empty_schema() -> None:
    """Start from nothing, whatever the database held before (seeded rows, an older schema). Going down
    the migrations instead would stop at any that refuse to drop data, by design."""
    from sqlalchemy import text as sql
    from sqlalchemy.ext.asyncio import create_async_engine

    eng = create_async_engine(TEST_DATABASE_URL)
    try:
        async with eng.begin() as conn:
            await conn.execute(sql("DROP SCHEMA public CASCADE"))
            await conn.execute(sql("CREATE SCHEMA public"))
    finally:
        await eng.dispose()


@pytest.fixture(scope="session", autouse=True)
def _migrated_database() -> Iterator[None]:
    asyncio.run(_empty_schema())
    env = {**os.environ, "DATABASE_URL": TEST_DATABASE_URL}
    subprocess.run(  # noqa: S603
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=ROOT,
        env=env,
        check=True,
        capture_output=True,
    )
    yield


@pytest.fixture(autouse=True)
async def _clean_database(_migrated_database: None) -> AsyncIterator[None]:
    yield
    async with engine.begin() as conn:
        await conn.execute(text(f"truncate {TABLES} restart identity cascade"))


@pytest.fixture
async def seeded() -> None:
    """The seed spaces, for tests that need them (every test starts from an empty database)."""
    from app.modules.rooms.seed import seed_porch
    from app.modules.spaces.seed import seed_spaces

    async with SessionLocal() as db:
        await seed_spaces(db)
        await seed_porch(db)


@pytest.fixture
def redis() -> fakeredis.FakeAsyncRedis:
    return fakeredis.FakeAsyncRedis(decode_responses=True)


@pytest.fixture(autouse=True)
async def _live_on_fake_redis(redis: fakeredis.FakeAsyncRedis) -> AsyncIterator[None]:
    """Live nudges go through the same in-memory Redis as everything else in a test."""
    live.use_redis(lambda: redis)
    yield
    await live.hub.close()


@pytest.fixture
def mailer() -> ConsoleMailer:
    return ConsoleMailer()


@pytest.fixture
async def client(
    redis: fakeredis.FakeAsyncRedis, mailer: ConsoleMailer
) -> AsyncIterator[httpx.AsyncClient]:
    app.dependency_overrides[get_redis] = lambda: redis
    app.dependency_overrides[get_mailer] = lambda: mailer
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="https://test") as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture
def storage(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> LocalStorage:
    """Photo storage in a throwaway folder (the real code path, minus the cloud)."""
    local = LocalStorage(tmp_path)
    monkeypatch.setattr(storage_module, "_storage", lambda: local)
    return local


@pytest.fixture(autouse=True)
def _no_knocking(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> None:
    """People come straight into rooms in tests, except in the ones about the door (test_door.py)."""
    if request.module.__name__.endswith("test_door"):
        return

    async def nobody(*_: object) -> None:
        return None

    monkeypatch.setattr("app.modules.rooms.door.host_here", nobody)
