"""Sign in with Apple differs from Google in three ways: the browser comes back with a POST, the client
secret is a JWT signed with your .p8 key, and `email_verified` may be the string "true".
Tested here against a fake Apple; it has not been tried against Apple itself.
"""

from collections.abc import AsyncIterator
from urllib.parse import urlencode

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from app.config import get_settings
from app.http import get_http
from app.main import app
from app.security import oidc
from tests.fake_idp import FakeIdp, redirect_params

P = "/v1/auth/oauth"


@pytest.fixture
async def apple(client: httpx.AsyncClient) -> AsyncIterator[FakeIdp]:
    fake = FakeIdp("apple")
    http = fake.http_client()
    app.dependency_overrides[get_http] = lambda: http
    oidc.clear_jwks_cache()
    yield fake
    await http.aclose()
    oidc.clear_jwks_cache()


def test_client_secret_is_a_short_lived_es256_jwt_for_this_app() -> None:
    s = get_settings()
    secret = oidc.apple_client_secret(s)
    header = jwt.get_unverified_header(secret)
    assert header["alg"] == "ES256"
    assert header["kid"] == "KEY1234567"
    assert s.apple_private_key
    private = serialization.load_pem_private_key(s.apple_private_key.encode(), None)
    assert isinstance(private, ec.EllipticCurvePrivateKey)
    claims = jwt.decode(
        secret,
        private.public_key(),
        algorithms=["ES256"],
        audience="https://appleid.apple.com",
    )
    assert claims["iss"] == "TEAM123456"
    assert claims["sub"] == "com.niamind.web"
    assert claims["exp"] - claims["iat"] <= 600


async def test_apple_start_asks_for_a_form_post_and_uses_a_cross_site_cookie(
    client: httpx.AsyncClient,
) -> None:
    r = await client.get(f"{P}/apple/start")
    loc = r.headers["location"]
    assert loc.startswith("https://appleid.apple.com/auth/authorize?")
    assert "response_mode=form_post" in loc
    cookie = r.headers["set-cookie"]
    assert "SameSite=none" in cookie
    assert "Secure" in cookie


async def test_apple_new_person_via_post_callback(
    client: httpx.AsyncClient, apple: FakeIdp
) -> None:
    start = await client.get(f"{P}/apple/start")
    code, state = apple.approve(
        start.headers["location"],
        sub="apple-001",
        email="amina@privaterelay.appleid.com",
        email_verified="true",  # Apple sends a string
    )
    r = await client.post(
        f"{P}/apple/callback",
        content=urlencode({"code": code, "state": state}),
        headers={"content-type": "application/x-www-form-urlencoded"},
    )
    assert redirect_params(r) == {"status": "signup"}
    assert (await client.get(f"{P}/pending")).json() == {
        "provider": "apple",
        "email": "amina@privaterelay.appleid.com",
    }
    done = await client.post(f"{P}/complete", json={"handle": "amina_k", "adult_18": True})
    assert done.status_code == 201
    assert done.json()["user"]["email_verified"] is True
    # the secret Apple received was the signed JWT, not a fixed string
    assert jwt.get_unverified_header(apple.last_token_form["client_secret"])["alg"] == "ES256"


async def test_apple_denied(client: httpx.AsyncClient, apple: FakeIdp) -> None:
    start = await client.get(f"{P}/apple/start")
    state = apple.approve(start.headers["location"], sub="a", email="a@example.com")[1]
    r = await client.post(
        f"{P}/apple/callback",
        content=urlencode({"error": "user_cancelled_authorize", "state": state}),
        headers={"content-type": "application/x-www-form-urlencoded"},
    )
    assert redirect_params(r) == {"status": "error", "code": "oauth_denied"}
