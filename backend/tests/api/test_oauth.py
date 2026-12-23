from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update

from app.db import SessionLocal
from app.http import get_http
from app.mailer import ConsoleMailer
from app.main import app
from app.modules.accounts.models import OAuthIdentity, User
from app.security import oidc
from tests.fake_idp import FakeIdp, other_key, redirect_params
from tests.helpers import PASSWORD, bearer, signup

P = "/v1/auth/oauth"


@pytest.fixture
async def idp(client: httpx.AsyncClient) -> AsyncIterator[FakeIdp]:
    fake = FakeIdp("google")
    http = fake.http_client()
    app.dependency_overrides[get_http] = lambda: http
    oidc.clear_jwks_cache()
    yield fake
    await http.aclose()
    oidc.clear_jwks_cache()


async def go(
    client: httpx.AsyncClient,
    idp: FakeIdp,
    *,
    sub: str = "g-111",
    email: str | None = "amara@example.com",
    email_verified: bool | str = True,
    start: str = f"{P}/google/start",
) -> httpx.Response:
    """Click 'Continue with Google', approve at the provider, come back. Returns the callback response."""
    r = await client.get(start)
    assert r.status_code == 303
    code, state = idp.approve(
        r.headers["location"], sub=sub, email=email, email_verified=email_verified
    )
    return await client.get(f"{P}/google/callback", params={"code": code, "state": state})


async def finish(client: httpx.AsyncClient, handle: str = "quiet_fox") -> httpx.Response:
    return await client.post(f"{P}/complete", json={"handle": handle, "adult_18": True})


async def refresh_token_works(client: httpx.AsyncClient) -> dict[str, Any]:
    r = await client.post("/v1/auth/refresh")
    assert r.status_code == 200, r.text
    data: dict[str, Any] = r.json()
    return data


# ------------------------------------------------------------------ the buttons and the first redirect


async def test_providers_lists_what_is_configured(client: httpx.AsyncClient) -> None:
    r = await client.get(f"{P}/providers")
    assert [p["id"] for p in r.json()] == ["google", "apple"]


async def test_start_redirects_to_google_with_pkce_state_and_nonce(
    client: httpx.AsyncClient,
) -> None:
    r = await client.get(f"{P}/google/start")
    assert r.status_code == 303
    loc = r.headers["location"]
    assert loc.startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    for part in (
        "response_type=code",
        "code_challenge_method=S256",
        "state=",
        "nonce=",
        "code_challenge=",
    ):
        assert part in loc
    assert "redirect_uri=https%3A%2F%2Fapi.test%2Fv1%2Fauth%2Foauth%2Fgoogle%2Fcallback" in loc
    assert "client_secret" not in loc
    cookie = r.headers["set-cookie"]
    assert "niamind_oauth_state=" in cookie
    assert "HttpOnly" in cookie


async def test_unknown_provider_is_404(client: httpx.AsyncClient) -> None:
    assert (await client.get(f"{P}/facebook/start")).status_code == 404


async def test_provider_without_keys_is_404(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "google_client_secret", None)
    assert (await client.get(f"{P}/google/start")).status_code == 404
    assert [p["id"] for p in (await client.get(f"{P}/providers")).json()] == ["apple"]


async def test_start_is_rate_limited(client: httpx.AsyncClient) -> None:
    for _ in range(120):
        assert (await client.get(f"{P}/google/start")).status_code == 303
    assert (await client.get(f"{P}/google/start")).status_code == 429


# ------------------------------------------------------------------ a brand new person


async def test_new_person_finishes_signup_without_a_second_trip_to_google(
    client: httpx.AsyncClient, idp: FakeIdp, mailer: ConsoleMailer
) -> None:
    r = await go(client, idp)
    assert redirect_params(r) == {"status": "signup"}
    assert (
        "refresh" not in r.headers.get("set-cookie", "").lower().split("niamind_oauth_pending")[0]
    )
    assert idp.token_calls == 1
    async with SessionLocal() as db:  # nothing is created until they confirm
        assert (await db.execute(select(User))).first() is None

    pending = await client.get(f"{P}/pending")
    assert pending.json() == {"provider": "google", "email": "amara@example.com"}

    done = await finish(client)
    assert done.status_code == 201
    body = done.json()
    assert body["user"]["email"] == "amara@example.com"
    assert body["user"]["email_verified"] is True  # Google verified it
    assert body["user"]["handle"] == "quiet_fox"
    assert (await client.get("/v1/me", headers=bearer(body))).status_code == 200
    assert (await client.get(f"{P}/pending")).status_code == 400  # the ticket is spent
    assert idp.token_calls == 1
    assert mailer.outbox == []

    async with SessionLocal() as db:
        user = (await db.execute(select(User))).scalar_one()
        assert user.password_hash is None
        ident = (await db.execute(select(OAuthIdentity))).scalar_one()
        assert (ident.provider, ident.subject) == ("google", "g-111")


async def test_the_token_endpoint_got_a_pkce_verifier_and_the_right_redirect_uri(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    await go(client, idp)
    form = idp.last_token_form
    assert form["grant_type"] == "authorization_code"
    assert len(form["code_verifier"]) >= 43
    assert form["redirect_uri"] == "https://api.test/v1/auth/oauth/google/callback"


async def test_finish_validates_and_keeps_the_ticket_on_a_taken_handle(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    await signup(client, 5, handle="taken_one")
    client.cookies.clear()
    await go(client, idp)
    assert (await finish(client, "taken_one")).status_code == 409
    assert (
        await client.post(f"{P}/complete", json={"handle": "fresh_one", "adult_18": False})
    ).status_code == 422
    assert (await finish(client, "admin")).status_code == 409  # reserved
    assert (await finish(client, "fresh_one")).status_code == 201  # same ticket still works


async def test_finish_without_a_ticket(client: httpx.AsyncClient) -> None:
    r = await finish(client)
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "oauth_pending_expired"


async def test_email_registered_while_choosing_a_handle(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    await go(client, idp)
    async with SessionLocal() as db:  # someone signs up with that address in the meantime
        from app.ids import uuid7

        db.add(
            User(
                id=uuid7(),
                email="amara@example.com",
                password_hash="x",
                handle="someone",
                display_name="s",
            )
        )  # noqa: S106
        await db.commit()
    r = await finish(client)
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "email_taken"


# ------------------------------------------------------------------ coming back


async def test_returning_person_is_signed_in_directly(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    await go(client, idp)
    await finish(client)
    client.cookies.clear()
    r = await go(client, idp)
    assert redirect_params(r) == {"status": "ok"}
    data = await refresh_token_works(client)
    assert data["user"]["handle"] == "quiet_fox"


async def test_signed_in_by_subject_even_if_the_google_email_changed(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    await go(client, idp)
    await finish(client)
    client.cookies.clear()
    r = await go(client, idp, email="renamed@example.com")  # same sub, new address
    assert redirect_params(r) == {"status": "ok"}
    assert (await refresh_token_works(client))["user"]["email"] == "amara@example.com"


async def test_return_to_is_kept_but_only_for_local_paths(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    await go(client, idp)
    await finish(client)
    client.cookies.clear()
    ok = await go(client, idp, start=f"{P}/google/start?return_to=/out-there")
    assert redirect_params(ok) == {"status": "ok", "return_to": "/out-there"}
    client.cookies.clear()
    for evil in ("//evil.example", "https://evil.example", "/\\evil.example"):
        r = await go(client, idp, start=f"{P}/google/start?return_to={evil}")
        assert "return_to" not in redirect_params(r)
        client.cookies.clear()


async def test_suspended_person_cannot_sign_in_with_google(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    await go(client, idp)
    await finish(client)
    async with SessionLocal() as db:
        await db.execute(update(User).values(status="suspended"))
        await db.commit()
    client.cookies.clear()
    r = await go(client, idp)
    assert redirect_params(r) == {"status": "error", "code": "oauth_failed"}
    assert (await client.post("/v1/auth/refresh")).status_code == 401


# ------------------------------------------------------------------ same email as an existing account


async def test_verified_email_account_is_linked_not_duplicated(
    client: httpx.AsyncClient, idp: FakeIdp, mailer: ConsoleMailer
) -> None:
    from tests.helpers import code_from

    data = await signup(client, 1, email="amara@example.com", confirmed=False)
    code = code_from(mailer.outbox[0].body)
    await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": code})
    mailer.outbox.clear()
    client.cookies.clear()

    r = await go(client, idp)
    assert redirect_params(r) == {"status": "ok"}  # straight in, no "finish" step
    me = await refresh_token_works(client)
    assert me["user"]["handle"] == "quiet_fox1"  # the existing account, not a new one
    async with SessionLocal() as db:
        assert len((await db.execute(select(User))).scalars().all()) == 1
    # the password still works, and the person is told a sign-in method was added
    ok = await client.post(
        "/v1/auth/login", json={"email": "amara@example.com", "password": PASSWORD}
    )
    assert ok.status_code == 200
    assert [m.subject for m in mailer.outbox] == ["Google was added to your Niamind account"]


async def test_unverified_email_account_is_taken_over_by_the_real_owner(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    """Pre-hijack defence: an attacker registered the victim's email first and knows that password."""
    attacker = await signup(client, 1, email="amara@example.com", confirmed=False)  # never verified
    client.cookies.clear()

    r = await go(client, idp)  # the real Amara arrives with Google
    assert redirect_params(r) == {"status": "ok"}

    # the attacker's password and the attacker's sessions are gone
    bad = await client.post(
        "/v1/auth/login", json={"email": "amara@example.com", "password": PASSWORD}
    )
    assert bad.status_code == 401
    assert (await client.get("/v1/me", headers=bearer(attacker))).status_code == 401
    me = await refresh_token_works(client)
    assert me["user"]["email_verified"] is True


async def test_unverified_google_email_is_never_trusted(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    await signup(client, 1, email="amara@example.com", confirmed=False)
    client.cookies.clear()
    for verified in (False, "false"):
        r = await go(client, idp, email_verified=verified)
        assert redirect_params(r) == {"status": "error", "code": "oauth_email_unverified"}
    r = await go(client, idp, email=None)
    assert redirect_params(r)["code"] == "oauth_email_unverified"
    async with SessionLocal() as db:
        assert (await db.execute(select(OAuthIdentity))).first() is None


async def test_a_second_google_account_cannot_attach_to_the_same_person_by_email(
    client: httpx.AsyncClient, idp: FakeIdp, mailer: ConsoleMailer
) -> None:
    from tests.helpers import code_from

    data = await signup(client, 1, email="amara@example.com", confirmed=False)
    await client.post(
        "/v1/auth/email/verify",
        headers=bearer(data),
        json={"code": code_from(mailer.outbox[0].body)},
    )
    client.cookies.clear()
    assert redirect_params(await go(client, idp, sub="g-1"))["status"] == "ok"
    client.cookies.clear()
    r = await go(client, idp, sub="g-2")  # a different Google account with the same address
    assert redirect_params(r) == {"status": "error", "code": "oauth_conflict"}


# ------------------------------------------------------------------ attacks on the callback


async def test_state_is_single_use(client: httpx.AsyncClient, idp: FakeIdp) -> None:
    start = await client.get(f"{P}/google/start")
    code, state = idp.approve(start.headers["location"], sub="g-1", email="a@example.com")
    first = await client.get(f"{P}/google/callback", params={"code": code, "state": state})
    assert redirect_params(first)["status"] == "signup"
    code2, _ = idp.approve(start.headers["location"], sub="g-1", email="a@example.com")
    replay = await client.get(f"{P}/google/callback", params={"code": code2, "state": state})
    assert redirect_params(replay) == {"status": "error", "code": "oauth_state"}


async def test_state_must_come_back_in_the_same_browser(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    start = await client.get(f"{P}/google/start")
    code, state = idp.approve(start.headers["location"], sub="g-1", email="a@example.com")
    client.cookies.clear()  # a different browser (login CSRF / a link sent to a victim)
    r = await client.get(f"{P}/google/callback", params={"code": code, "state": state})
    assert redirect_params(r) == {"status": "error", "code": "oauth_state"}
    assert idp.token_calls == 0  # we never even asked Google


@pytest.mark.parametrize("params", [{}, {"state": "nonsense", "code": "x"}, {"code": "x"}])
async def test_garbage_callbacks(
    client: httpx.AsyncClient, idp: FakeIdp, params: dict[str, str]
) -> None:
    r = await client.get(f"{P}/google/callback", params=params)
    assert redirect_params(r)["status"] == "error"


async def test_person_says_no_at_google(client: httpx.AsyncClient, idp: FakeIdp) -> None:
    start = await client.get(f"{P}/google/start")
    state = idp.approve(start.headers["location"], sub="g", email="a@example.com")[1]
    r = await client.get(f"{P}/google/callback", params={"error": "access_denied", "state": state})
    assert redirect_params(r) == {"status": "error", "code": "oauth_denied"}


async def _tampered(client: httpx.AsyncClient, idp: FakeIdp) -> dict[str, str]:
    r = await go(client, idp)
    params = redirect_params(r)
    async with SessionLocal() as db:
        assert (await db.execute(select(User))).first() is None
    return params


@pytest.mark.parametrize(
    "override",
    [
        {"nonce": "someone-elses-nonce"},
        {"aud": "another-app.apps.googleusercontent.com"},
        {"iss": "https://evil.example"},
        {"exp": 1},
        {"sub": None},
    ],
)
async def test_forged_or_stale_id_tokens_are_rejected(
    client: httpx.AsyncClient, idp: FakeIdp, override: dict[str, Any]
) -> None:
    idp.overrides = override
    assert await _tampered(client, idp) == {"status": "error", "code": "oauth_failed"}


async def test_id_token_signed_with_an_unknown_key_is_rejected(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    idp.signing_key = other_key()
    assert await _tampered(client, idp) == {"status": "error", "code": "oauth_failed"}


async def test_token_endpoint_failure_is_a_clean_error(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    idp.fail_token_endpoint = True
    assert await _tampered(client, idp) == {"status": "error", "code": "oauth_failed"}


# ------------------------------------------------------------------ settings: link, list, unlink


async def test_link_google_from_settings_even_with_a_different_email(
    client: httpx.AsyncClient, idp: FakeIdp, mailer: ConsoleMailer
) -> None:
    data = await signup(client, 1, email="work@example.com")
    mailer.outbox.clear()
    r = await client.post(f"{P}/google/link", headers=bearer(data))
    assert r.status_code == 200
    code, state = idp.approve(r.json()["url"], sub="g-7", email="personal@gmail.example")
    cb = await client.get(f"{P}/google/callback", params={"code": code, "state": state})
    assert redirect_params(cb) == {"status": "linked"}
    ids = (await client.get("/v1/me/identities", headers=bearer(data))).json()
    assert ids["has_password"] is True
    assert [(i["provider"], i["email"]) for i in ids["identities"]] == [
        ("google", "personal@gmail.example")
    ]
    assert len(mailer.outbox) == 1
    # and now Google signs into that same account
    client.cookies.clear()
    assert (
        redirect_params(await go(client, idp, sub="g-7", email="personal@gmail.example"))["status"]
        == "ok"
    )
    assert (await refresh_token_works(client))["user"]["email"] == "work@example.com"


async def test_link_requires_sign_in(client: httpx.AsyncClient) -> None:
    assert (await client.post(f"{P}/google/link")).status_code == 401


async def test_google_account_belonging_to_someone_else_cannot_be_linked(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    await go(client, idp, sub="g-9", email="owner@example.com")
    await finish(client, "the_owner")
    client.cookies.clear()
    other = await signup(client, 2)
    r = await client.post(f"{P}/google/link", headers=bearer(other))
    code, state = idp.approve(r.json()["url"], sub="g-9", email="owner@example.com")
    cb = await client.get(f"{P}/google/callback", params={"code": code, "state": state})
    assert redirect_params(cb) == {"status": "error", "code": "oauth_conflict"}


async def test_cannot_remove_the_only_way_in_but_can_once_there_is_a_password(
    client: httpx.AsyncClient, idp: FakeIdp, mailer: ConsoleMailer
) -> None:
    from tests.helpers import code_from

    await go(client, idp)
    done = await finish(client)
    me = done.json()
    ids = (await client.get("/v1/me/identities", headers=bearer(me))).json()
    assert ids["has_password"] is False
    blocked = await client.delete("/v1/me/identities/google", headers=bearer(me))
    assert blocked.status_code == 400
    assert blocked.json()["error"]["code"] == "last_sign_in_method"

    # no password yet, so "change password" explains what to do instead
    cp = await client.post(
        "/v1/auth/password/change",
        headers=bearer(me),
        json={"current_password": "x" * 12, "new_password": PASSWORD},
    )
    assert cp.status_code == 400
    assert cp.json()["error"]["code"] == "no_password"

    # "forgot password" is the way to create one
    mailer.outbox.clear()
    await client.post("/v1/auth/password/forgot", json={"email": "amara@example.com"})
    reset = await client.post(
        "/v1/auth/password/reset",
        json={
            "email": "amara@example.com",
            "code": code_from(mailer.outbox[0].body),
            "new_password": PASSWORD,
        },
    )
    assert reset.status_code == 204
    login = await client.post(
        "/v1/auth/login", json={"email": "amara@example.com", "password": PASSWORD}
    )
    assert login.status_code == 200
    fresh = login.json()
    assert (
        await client.delete("/v1/me/identities/google", headers=bearer(fresh))
    ).status_code == 204
    assert (
        await client.delete("/v1/me/identities/google", headers=bearer(fresh))
    ).status_code == 404


async def test_google_only_account_gets_the_same_login_failure_as_everyone(
    client: httpx.AsyncClient, idp: FakeIdp
) -> None:
    await go(client, idp)
    await finish(client)
    r = await client.post(
        "/v1/auth/login", json={"email": "amara@example.com", "password": "anything at all"}
    )
    unknown = await client.post(
        "/v1/auth/login", json={"email": "nobody@example.com", "password": "anything at all"}
    )
    assert r.status_code == unknown.status_code == 401
    assert r.json() == unknown.json()
