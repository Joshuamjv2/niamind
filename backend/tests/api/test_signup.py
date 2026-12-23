import httpx
import pytest
from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.mailer import ConsoleMailer
from app.modules.accounts.models import Consent, RefreshToken, User
from tests.helpers import PASSWORD, bearer, signup, signup_body


async def test_signup_returns_tokens_user_and_cookie(client: httpx.AsyncClient) -> None:
    r = await client.post("/v1/auth/signup", json=signup_body(display_name="Quiet fox"))
    assert r.status_code == 201
    data = r.json()
    assert data["token_type"] == "bearer"
    assert data["expires_in"] == 900
    assert data["user"]["email"] == "person1@example.com"
    assert data["user"]["handle"] == "quiet_fox1"
    assert data["user"]["display_name"] == "Quiet fox"
    assert data["user"]["email_verified"] is False
    assert "password" not in r.text
    cookie = r.headers["set-cookie"]
    assert "niamind_refresh=" in cookie
    assert "HttpOnly" in cookie
    assert "Path=/v1/auth" in cookie
    assert "SameSite=lax" in cookie


async def test_signup_stores_hash_and_consents_never_the_password(
    client: httpx.AsyncClient,
) -> None:
    await signup(client)
    async with SessionLocal() as db:
        user = (await db.execute(select(User))).scalar_one()
        assert user.password_hash is not None
        assert user.password_hash.startswith("$argon2id$")
        assert PASSWORD not in user.password_hash
        kinds = {c.kind for c in (await db.execute(select(Consent))).scalars()}
        assert kinds == {"adult_18", "terms"}
        token = (await db.execute(select(RefreshToken))).scalar_one()
        assert len(token.token_hash) == 64  # sha256 hex, not the raw token


async def test_display_name_defaults_to_handle(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    assert data["user"]["display_name"] == "quiet_fox1"


async def test_signup_sends_a_verification_code(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    await signup(client)
    assert len(mailer.outbox) == 1
    assert mailer.outbox[0].to == "person1@example.com"


async def test_duplicate_email_any_case(client: httpx.AsyncClient) -> None:
    await signup(client)
    r = await client.post(
        "/v1/auth/signup", json=signup_body(1, email="PERSON1@Example.com", handle="other_one")
    )
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "email_taken"


async def test_duplicate_and_reserved_handles(client: httpx.AsyncClient) -> None:
    await signup(client)
    r = await client.post("/v1/auth/signup", json=signup_body(2, handle="QUIET_FOX1"))
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "handle_taken"
    r = await client.post("/v1/auth/signup", json=signup_body(3, handle="admin"))
    assert r.status_code == 409


async def test_weak_password_is_a_field_error(client: httpx.AsyncClient) -> None:
    r = await client.post("/v1/auth/signup", json=signup_body(password="short"))
    assert r.status_code == 422
    body = r.json()["error"]
    assert body["code"] == "validation_error"
    assert body["details"]["fields"][0]["field"] == "password"


async def test_must_confirm_adult(client: httpx.AsyncClient) -> None:
    r = await client.post("/v1/auth/signup", json=signup_body(adult_18=False))
    assert r.status_code == 422
    assert "18" in r.text


async def test_unknown_and_privileged_fields_rejected(client: httpx.AsyncClient) -> None:
    r = await client.post("/v1/auth/signup", json=signup_body(is_staff=True))
    assert r.status_code == 422


async def test_bad_email(client: httpx.AsyncClient) -> None:
    r = await client.post("/v1/auth/signup", json=signup_body(email="not-an-email"))
    assert r.status_code == 422


async def test_a_whole_room_can_sign_up_on_one_wifi_but_a_flood_cannot(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert get_settings().signup_per_ip_per_hour >= 100
    monkeypatch.setattr(get_settings(), "signup_per_ip_per_hour", 12)
    for n in range(12):
        await signup(client, n)
    r = await client.post("/v1/auth/signup", json=signup_body(99))
    assert r.status_code == 429
    assert r.headers["retry-after"]


async def test_handle_check(client: httpx.AsyncClient) -> None:
    await signup(client)
    free = (await client.get("/v1/handles/check", params={"h": "Brand_New"})).json()
    assert free == {"handle": "brand_new", "available": True, "reason": None}
    taken = (await client.get("/v1/handles/check", params={"h": "quiet_fox1"})).json()
    assert taken["available"] is False
    bad = (await client.get("/v1/handles/check", params={"h": "no spaces"})).json()
    assert bad["available"] is False


async def test_me_after_signup(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    r = await client.get("/v1/me", headers=bearer(data))
    assert r.status_code == 200
    assert r.json()["handle"] == "quiet_fox1"
