import time

import jwt
import pytest

from app.security import oidc
from tests.fake_idp import KID, FakeIdp


@pytest.fixture(autouse=True)
def _fresh_cache() -> None:
    oidc.clear_jwks_cache()


def _token(idp: FakeIdp, **claims: object) -> str:
    now = int(time.time())
    base = {
        "iss": "https://accounts.google.com",
        "aud": idp.provider.client_id,
        "sub": "s",
        "iat": now,
        "exp": now + 60,
        "nonce": "n",
    }
    return jwt.encode({**base, **claims}, idp.signing_key, algorithm="RS256", headers={"kid": KID})


def test_pkce_challenge_matches_the_rfc_example() -> None:
    # RFC 7636 appendix B
    assert oidc.pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk") == (
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    )


async def test_valid_token_gives_an_identity() -> None:
    idp = FakeIdp()
    async with idp.http_client() as http:
        ident = await oidc.verify_id_token(
            http,
            idp.provider,
            _token(idp, email="A@Example.com", email_verified=True),
            nonce="n",
        )
    assert (ident.provider, ident.subject, ident.email, ident.email_verified) == (
        "google",
        "s",
        "a@example.com",
        True,
    )


async def test_rotated_signing_key_is_picked_up_with_one_refetch() -> None:
    idp = FakeIdp()
    oidc._jwks_cache[idp.provider.jwks_uri] = (time.time(), {"keys": []})  # stale cache
    async with idp.http_client() as http:
        ident = await oidc.verify_id_token(http, idp.provider, _token(idp), nonce="n")
    assert ident.subject == "s"


@pytest.mark.parametrize("alg", ["HS256", "none"])
async def test_algorithm_confusion_is_rejected(alg: str) -> None:
    idp = FakeIdp()
    secret = None if alg == "none" else "x" * 40
    forged = jwt.encode(
        {
            "iss": "https://accounts.google.com",
            "aud": idp.provider.client_id,
            "sub": "s",
            "iat": int(time.time()),
            "exp": int(time.time()) + 60,
            "nonce": "n",
        },
        secret,  # type: ignore[arg-type]
        algorithm=alg,
        headers={"kid": KID},
    )
    async with idp.http_client() as http:
        with pytest.raises(oidc.OidcError):
            await oidc.verify_id_token(http, idp.provider, forged, nonce="n")


async def test_garbage_token_is_an_oidc_error() -> None:
    idp = FakeIdp()
    async with idp.http_client() as http:
        with pytest.raises(oidc.OidcError):
            await oidc.verify_id_token(http, idp.provider, "not-a-jwt", nonce="n")


def test_authorize_url_never_contains_the_secret_or_verifier() -> None:
    p = oidc.get_provider("google")
    assert p
    url = oidc.authorize_url(p, state="S", nonce="N", verifier="V" * 50)
    assert "V" * 50 not in url
    assert "secret" not in url
