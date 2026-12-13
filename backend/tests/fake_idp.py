"""A stand-in for Google/Apple: real RSA keys, a real JWKS document, a token endpoint that checks PKCE.

Lets the tests run the whole sign-in with genuinely signed ID tokens and no network.
"""

import base64
import hashlib
import json
import time
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm

from app.config import get_settings
from app.security import oidc

_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
KID = "test-key-1"


def _challenge(verifier: str) -> str:
    return (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    )


class FakeIdp:
    def __init__(self, provider_id: str = "google") -> None:
        provider = oidc.get_provider(provider_id)
        assert provider, f"{provider_id} is not configured in the test environment"
        self.provider: oidc.Provider = provider
        self.codes: dict[str, dict[str, Any]] = {}
        self.token_calls = 0
        self.last_token_form: dict[str, str] = {}
        self.overrides: dict[str, Any] = {}  # claims to tamper with on the next token
        self.signing_key: Any = _KEY
        self.fail_token_endpoint = False

    # what the person's browser does at the provider: approve and get sent back with a code
    def approve(
        self,
        authorize_location: str,
        *,
        sub: str,
        email: str | None,
        email_verified: bool | str = True,
    ) -> tuple[str, str]:
        q = {k: v[0] for k, v in parse_qs(urlparse(authorize_location).query).items()}
        assert q["code_challenge_method"] == "S256"
        assert q["client_id"] == self.provider.client_id
        code = f"code-{len(self.codes) + 1}"
        self.codes[code] = {
            "nonce": q["nonce"],
            "challenge": q["code_challenge"],
            "redirect_uri": q["redirect_uri"],
            "sub": sub,
            "email": email,
            "email_verified": email_verified,
        }
        return code, q["state"]

    def jwks(self) -> dict[str, Any]:
        jwk = json.loads(RSAAlgorithm.to_jwk(_KEY.public_key()))
        return {"keys": [{**jwk, "kid": KID, "alg": "RS256", "use": "sig"}]}

    def _id_token(self, rec: dict[str, Any]) -> str:
        now = int(time.time())
        claims: dict[str, Any] = {
            "iss": self.provider.issuers[0],
            "aud": self.provider.client_id,
            "sub": rec["sub"],
            "iat": now,
            "exp": now + 300,
            "nonce": rec["nonce"],
        }
        if rec["email"] is not None:
            claims["email"] = rec["email"]
            claims["email_verified"] = rec["email_verified"]
        claims.update(self.overrides)
        claims = {k: v for k, v in claims.items() if v is not None}
        return jwt.encode(claims, self.signing_key, algorithm="RS256", headers={"kid": KID})

    def handle(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == self.provider.jwks_uri:
            return httpx.Response(200, json=self.jwks())
        if url == self.provider.token_url:
            self.token_calls += 1
            if self.fail_token_endpoint:
                return httpx.Response(400, json={"error": "invalid_grant"})
            form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
            self.last_token_form = form
            rec = self.codes.pop(form.get("code", ""), None)  # a code works once
            if rec is None:
                return httpx.Response(400, json={"error": "invalid_grant"})
            if _challenge(form.get("code_verifier", "")) != rec["challenge"]:
                return httpx.Response(400, json={"error": "invalid_grant", "why": "pkce"})
            if form.get("redirect_uri") != rec["redirect_uri"]:
                return httpx.Response(400, json={"error": "invalid_grant", "why": "redirect_uri"})
            if form.get("client_id") != self.provider.client_id or not form.get("client_secret"):
                return httpx.Response(401, json={"error": "invalid_client"})
            return httpx.Response(200, json={"id_token": self._id_token(rec), "access_token": "x"})
        return httpx.Response(404)

    def http_client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self.handle))


def other_key() -> Any:
    return _OTHER_KEY


def redirect_params(response: httpx.Response) -> dict[str, str]:
    """The query of the redirect back to the web app, e.g. {"status": "ok"}."""
    assert response.status_code == 303, response.text
    loc = response.headers["location"]
    assert loc.startswith(get_settings().frontend_url + "/auth/callback?"), loc
    return {k: v[0] for k, v in parse_qs(urlparse(loc).query).items()}
