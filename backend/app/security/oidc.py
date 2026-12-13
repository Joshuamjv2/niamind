"""OpenID Connect sign-in (authorization code flow with PKCE), for Google and Apple.

Rules this file enforces, because each one closes a real attack:
  * `state` ties the callback to the browser that started it (login CSRF)
  * PKCE `code_verifier` ties the code to us (code interception)
  * `nonce` ties the ID token to this attempt (token replay)
  * the ID token signature is checked against the provider's published keys, plus issuer, audience and expiry
The person is identified by (provider, `sub`). The email address is only ever a hint.
"""

import base64
import hashlib
import secrets
import time
from dataclasses import dataclass, replace
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from app.config import Settings, get_settings


class OidcError(Exception):
    """Anything wrong with the provider's answer. `code` is shown to the app; `detail` only goes to logs."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(detail or code)
        self.code = code
        self.detail = detail


@dataclass(frozen=True)
class Identity:
    provider: str
    subject: str
    email: str | None
    email_verified: bool


@dataclass(frozen=True)
class Provider:
    id: str
    name: str
    authorize_url: str
    token_url: str
    jwks_uri: str
    issuers: tuple[str, ...]
    scope: str
    client_id: str
    form_post: bool = False  # Apple sends the browser back with a POST


_GOOGLE = Provider(
    id="google",
    name="Google",
    authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
    token_url="https://oauth2.googleapis.com/token",  # noqa: S106
    jwks_uri="https://www.googleapis.com/oauth2/v3/certs",
    issuers=("https://accounts.google.com", "accounts.google.com"),
    scope="openid email",
    client_id="",
)
_APPLE = Provider(
    id="apple",
    name="Apple",
    authorize_url="https://appleid.apple.com/auth/authorize",
    token_url="https://appleid.apple.com/auth/token",  # noqa: S106
    jwks_uri="https://appleid.apple.com/auth/keys",
    issuers=("https://appleid.apple.com",),
    scope="email",
    client_id="",
    form_post=True,
)


def get_provider(provider_id: str, settings: Settings | None = None) -> Provider | None:
    """The provider if it is switched on (its keys are configured), else None."""
    s = settings or get_settings()
    if provider_id == "google" and s.google_client_id and s.google_client_secret:
        return replace(_GOOGLE, client_id=s.google_client_id)
    if (
        provider_id == "apple"
        and s.apple_client_id
        and s.apple_team_id
        and s.apple_key_id
        and s.apple_private_key
    ):
        return replace(_APPLE, client_id=s.apple_client_id)
    return None


def enabled_providers(settings: Settings | None = None) -> list[Provider]:
    return [p for pid in ("google", "apple") if (p := get_provider(pid, settings))]


def redirect_uri(provider: Provider, settings: Settings | None = None) -> str:
    base = (settings or get_settings()).public_api_url.rstrip("/")
    return f"{base}/v1/auth/oauth/{provider.id}/callback"


# ------------------------------------------------------------------ PKCE and the authorize URL


def new_secret(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def pkce_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def authorize_url(provider: Provider, *, state: str, nonce: str, verifier: str) -> str:
    params = {
        "response_type": "code",
        "client_id": provider.client_id,
        "redirect_uri": redirect_uri(provider),
        "scope": provider.scope,
        "state": state,
        "nonce": nonce,
        "code_challenge": pkce_challenge(verifier),
        "code_challenge_method": "S256",
    }
    if provider.form_post:
        params["response_mode"] = "form_post"
    else:
        params["prompt"] = "select_account"
    return f"{provider.authorize_url}?{urlencode(params)}"


def apple_client_secret(settings: Settings | None = None, *, now: float | None = None) -> str:
    """Apple wants a short-lived JWT, signed with your .p8 key, instead of a fixed secret."""
    s = settings or get_settings()
    assert s.apple_private_key and s.apple_team_id and s.apple_key_id and s.apple_client_id
    issued = int(now or time.time())
    return jwt.encode(
        {
            "iss": s.apple_team_id,
            "iat": issued,
            "exp": issued + 600,
            "aud": "https://appleid.apple.com",
            "sub": s.apple_client_id,
        },
        s.apple_private_key.replace("\\n", "\n"),
        algorithm="ES256",
        headers={"kid": s.apple_key_id},
    )


def _client_secret(provider: Provider) -> str:
    s = get_settings()
    if provider.id == "apple":
        return apple_client_secret(s)
    assert s.google_client_secret
    return s.google_client_secret


# ------------------------------------------------------------------ talking to the provider

_JWKS_TTL = 3600
_jwks_cache: dict[str, tuple[float, dict[str, Any]]] = {}


def clear_jwks_cache() -> None:
    _jwks_cache.clear()


async def _jwks(http: httpx.AsyncClient, uri: str, *, force: bool = False) -> dict[str, Any]:
    cached = _jwks_cache.get(uri)
    if cached and not force and time.time() - cached[0] < _JWKS_TTL:
        return cached[1]
    try:
        r = await http.get(uri)
        r.raise_for_status()
        keys: dict[str, Any] = r.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise OidcError("oauth_unavailable", f"could not fetch keys: {exc}") from exc
    _jwks_cache[uri] = (time.time(), keys)
    return keys


async def exchange_code(
    http: httpx.AsyncClient, provider: Provider, *, code: str, verifier: str
) -> str:
    """Swap the one-time code for an ID token. Returns the raw ID token."""
    try:
        r = await http.post(
            provider.token_url,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri(provider),
                "client_id": provider.client_id,
                "client_secret": _client_secret(provider),
                "code_verifier": verifier,
            },
            headers={"Accept": "application/json"},
        )
    except httpx.HTTPError as exc:
        raise OidcError("oauth_unavailable", f"token request failed: {exc}") from exc
    if r.status_code != 200:
        raise OidcError("oauth_failed", f"token endpoint said {r.status_code}: {r.text[:200]}")
    token = r.json().get("id_token")
    if not isinstance(token, str):
        raise OidcError("oauth_failed", "no id_token in the response")
    return token


async def verify_id_token(
    http: httpx.AsyncClient, provider: Provider, id_token: str, *, nonce: str
) -> Identity:
    try:
        header = jwt.get_unverified_header(id_token)
    except jwt.PyJWTError as exc:
        raise OidcError("oauth_failed", f"unreadable id_token: {exc}") from exc
    if (
        header.get("alg") != "RS256"
    ):  # both providers sign with RS256; never trust the token's own choice
        raise OidcError("oauth_failed", f"unexpected alg {header.get('alg')}")

    kid = header.get("kid")
    key = None
    for force in (False, True):  # a rotated key shows up as an unknown kid: refetch once
        keys = await _jwks(http, provider.jwks_uri, force=force)
        key = next((k for k in keys.get("keys", []) if k.get("kid") == kid), None)
        if key:
            break
    if key is None:
        raise OidcError("oauth_failed", "signing key not found")

    try:
        claims = jwt.decode(
            id_token,
            jwt.PyJWK(key).key,
            algorithms=["RS256"],
            audience=provider.client_id,
            issuer=list(provider.issuers),
            options={"require": ["exp", "iat", "sub", "aud", "iss"]},
            leeway=30,
        )
    except jwt.PyJWTError as exc:
        raise OidcError("oauth_failed", f"id_token rejected: {exc}") from exc

    if not secrets.compare_digest(str(claims.get("nonce", "")), nonce):
        raise OidcError("oauth_failed", "nonce mismatch")

    email = claims.get("email")
    verified = claims.get("email_verified")
    return Identity(
        provider=provider.id,
        subject=str(claims["sub"]),
        email=str(email).strip().lower() if email else None,
        email_verified=verified is True or verified == "true",  # Apple sends the string "true"
    )
