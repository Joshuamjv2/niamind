import asyncio
import hashlib
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select, text

from app.config import get_settings
from app.db import SessionLocal, engine
from app.mailer import ConsoleMailer
from app.maintenance import cleanup_expired, run_once
from app.modules.accounts.models import AuthChallenge, RefreshToken
from app.modules.media.storage import LocalStorage
from app.security import breach, passwords, turnstile
from tests.helpers import PASSWORD, bearer, code_from, signup, signup_body

XFF = "x-forwarded-for"  # the test peer is loopback, so this header is believed


def fake_http(
    monkeypatch: pytest.MonkeyPatch, module: Any, handler: Callable[[httpx.Request], httpx.Response]
) -> list[httpx.Request]:
    seen: list[httpx.Request] = []

    def _handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    http = httpx.AsyncClient(transport=httpx.MockTransport(_handle))

    async def _get() -> httpx.AsyncClient:
        return http

    monkeypatch.setattr(module, "get_http", _get)
    return seen


# --- whole-API request limit -------------------------------------------------------------------


async def test_one_address_cannot_flood_the_api(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "api_requests_per_minute", 3)
    for _ in range(3):
        assert (
            await client.get("/v1/auth/oauth/providers", headers={XFF: "198.51.100.1"})
        ).status_code == 200
    r = await client.get("/v1/auth/oauth/providers", headers={XFF: "198.51.100.1"})
    assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited"
    assert "retry-after" in r.headers
    # somebody else is not affected, and health checks are never limited
    assert (
        await client.get("/v1/auth/oauth/providers", headers={XFF: "198.51.100.2"})
    ).status_code == 200
    for _ in range(5):
        assert (await client.get("/healthz", headers={XFF: "198.51.100.1"})).status_code == 200


# --- one account, many addresses ---------------------------------------------------------------


async def test_guessing_one_account_from_many_addresses_is_slowed(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await signup(client)
    monkeypatch.setattr(get_settings(), "login_account_max_failures", 3)
    bad = {"email": "person1@example.com", "password": "wrong wrong wrong"}
    for n in range(3):
        r = await client.post("/v1/auth/login", json=bad, headers={XFF: f"198.51.100.{n + 10}"})
        assert r.status_code == 401
    r = await client.post("/v1/auth/login", json=bad, headers={XFF: "198.51.100.99"})
    assert r.status_code == 429
    # and the right password from a fresh address is held back too, for this short window
    good = {"email": "person1@example.com", "password": PASSWORD}
    assert (
        await client.post("/v1/auth/login", json=good, headers={XFF: "198.51.100.98"})
    ).status_code == 429


# --- hashing does not eat all the memory --------------------------------------------------------


async def test_only_a_few_password_hashes_run_at_once(monkeypatch: pytest.MonkeyPatch) -> None:
    running = peak = 0

    def slow_hash(_: str) -> str:
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        import time

        time.sleep(0.05)
        running -= 1
        return "hash"

    monkeypatch.setattr(passwords, "hash_password_sync", slow_hash)
    monkeypatch.setattr(passwords, "_gate", None)
    monkeypatch.setattr(get_settings(), "argon2_concurrency", 2)
    await asyncio.gather(*(passwords.hash_password("x") for _ in range(8)))
    assert peak == 2


# --- Turnstile ---------------------------------------------------------------------------------


@pytest.fixture
def bot_check(monkeypatch: pytest.MonkeyPatch) -> list[httpx.Request]:
    monkeypatch.setattr(get_settings(), "turnstile_secret_key", "secret")

    def handler(request: httpx.Request) -> httpx.Response:
        ok = b"response=good-token" in request.content
        return httpx.Response(200, json={"success": ok})

    return fake_http(monkeypatch, turnstile, handler)


async def test_signup_needs_the_bot_check_when_it_is_on(
    client: httpx.AsyncClient, bot_check: list[httpx.Request]
) -> None:
    r = await client.post("/v1/auth/signup", json=signup_body())
    assert r.status_code == 400 and r.json()["error"]["code"] == "bot_check_required"
    r = await client.post("/v1/auth/signup", json=signup_body(turnstile_token="bad-token"))
    assert r.status_code == 400 and r.json()["error"]["code"] == "bot_check_failed"
    r = await client.post("/v1/auth/signup", json=signup_body(turnstile_token="good-token"))
    assert r.status_code == 201
    body = bot_check[-1].content.decode()
    assert "secret=secret" in body and "remoteip=" in body


async def test_only_signing_up_asks_for_the_bot_check(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await signup(client)  # bot check still off here
    monkeypatch.setattr(get_settings(), "turnstile_secret_key", "secret")
    bad = {"email": "person1@example.com", "password": "wrong wrong wrong"}
    for _ in range(4):
        assert (await client.post("/v1/auth/login", json=bad)).status_code == 401
    r = await client.post("/v1/auth/login", json={**bad, "password": PASSWORD})
    assert r.status_code == 200
    r = await client.post("/v1/auth/password/forgot", json={"email": "person1@example.com"})
    assert r.status_code == 202


async def test_a_flood_of_signups_is_noticed(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(get_settings(), "signups_worth_a_look", 2)
    for n in (1, 2, 3):
        await signup(client, n)
    assert [r.message for r in caplog.records if "sign-ups" in r.message] == [
        "unusually many sign-ups: 2 in the last hour"
    ]


async def test_bot_check_outage_does_not_lock_people_out(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "turnstile_secret_key", "secret")

    def down(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no route")

    fake_http(monkeypatch, turnstile, down)
    r = await client.post("/v1/auth/signup", json=signup_body(turnstile_token="whatever"))
    assert r.status_code == 201


async def test_a_wrong_key_of_ours_does_not_lock_people_out(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(get_settings(), "turnstile_secret_key", "typo")

    def wrong(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"success": False, "error-codes": ["invalid-input-secret"]})

    fake_http(monkeypatch, turnstile, wrong)
    r = await client.post("/v1/auth/signup", json=signup_body(turnstile_token="whatever"))
    assert r.status_code == 201
    assert any("invalid-input-secret" in x.getMessage() for x in caplog.records)


# --- breached passwords --------------------------------------------------------------------------

LEAKED = "Tr0ub4dor&3 horse"


def pwned_handler(request: httpx.Request) -> httpx.Response:
    digest = hashlib.sha1(LEAKED.encode(), usedforsecurity=False).hexdigest().upper()  # noqa: S324
    assert len(request.url.path) == len("/range/") + 5  # only 5 characters of the hash are sent
    assert request.headers["add-padding"] == "true"
    lines = [f"{digest[5:]}:12345", "0" * 35 + ":0"]
    return httpx.Response(200, text="\r\n".join(lines))


async def test_leaked_passwords_are_refused_when_checking_is_on(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "check_breached_passwords", True)
    fake_http(monkeypatch, breach, pwned_handler)
    r = await client.post("/v1/auth/signup", json=signup_body(password=LEAKED))
    assert r.status_code == 422
    assert r.json()["error"]["details"]["fields"][0]["field"] == "password"
    assert "data leak" in r.json()["error"]["details"]["fields"][0]["message"]


async def test_other_passwords_pass_the_leak_check(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "check_breached_passwords", True)
    fake_http(monkeypatch, breach, pwned_handler)
    r = await client.post(
        "/v1/auth/signup", json=signup_body(password="a different long passphrase")
    )
    assert r.status_code == 201


async def test_leak_check_is_skipped_when_off_or_unreachable(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen = fake_http(monkeypatch, breach, pwned_handler)
    assert (
        await client.post("/v1/auth/signup", json=signup_body(password=LEAKED))
    ).status_code == 201
    assert seen == []  # off: nothing was sent
    monkeypatch.setattr(get_settings(), "check_breached_passwords", True)

    def down(_: httpx.Request) -> httpx.Response:
        return httpx.Response(503)

    fake_http(monkeypatch, breach, down)
    assert (
        await client.post("/v1/auth/signup", json=signup_body(2, password=LEAKED))
    ).status_code == 201


async def test_leak_check_also_guards_password_change(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    auth = bearer(await signup(client))
    monkeypatch.setattr(get_settings(), "check_breached_passwords", True)
    fake_http(monkeypatch, breach, pwned_handler)
    r = await client.post(
        "/v1/auth/password/change",
        json={"current_password": PASSWORD, "new_password": LEAKED},
        headers=auth,
    )
    assert r.status_code == 422


# --- throw-away emails ---------------------------------------------------------------------------


@pytest.mark.parametrize("email", ["x@mailinator.com", "x@Mailinator.COM", "x@a.b.yopmail.com"])
async def test_throwaway_email_domains_are_refused(client: httpx.AsyncClient, email: str) -> None:
    r = await client.post("/v1/auth/signup", json=signup_body(email=email))
    assert r.status_code == 422
    assert r.json()["error"]["details"]["fields"][0]["field"] == "email"


async def test_real_domains_and_lookalikes_are_fine(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert (
        await client.post("/v1/auth/signup", json=signup_body(1, email="a@mailinator.com.au"))
    ).status_code == 201
    monkeypatch.setattr(get_settings(), "block_disposable_emails", False)
    assert (
        await client.post("/v1/auth/signup", json=signup_body(2, email="b@mailinator.com"))
    ).status_code == 201


# --- "your password was changed" ------------------------------------------------------------------


async def test_changing_the_password_sends_an_alert(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    auth = bearer(await signup(client))
    mailer.outbox.clear()
    r = await client.post(
        "/v1/auth/password/change",
        json={"current_password": PASSWORD, "new_password": "another long passphrase"},
        headers=auth,
    )
    assert r.status_code == 200
    [mail] = mailer.outbox
    assert mail.to == "person1@example.com" and "password was changed" in mail.subject
    assert "Forgot password" in mail.body


async def test_resetting_the_password_sends_an_alert(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    await signup(client)
    await client.post("/v1/auth/password/forgot", json={"email": "person1@example.com"})
    code = code_from(mailer.outbox[-1].body)
    mailer.outbox.clear()
    r = await client.post(
        "/v1/auth/password/reset",
        json={
            "email": "person1@example.com",
            "code": code,
            "new_password": "another long passphrase",
        },
    )
    assert r.status_code == 204
    assert [m.subject for m in mailer.outbox] == ["Your Niamind password was changed"]


# --- housekeeping ----------------------------------------------------------------------------------


async def test_cleanup_removes_only_long_expired_sessions_and_codes(
    client: httpx.AsyncClient,
) -> None:
    await signup(client)  # makes a live session and a live email code
    old = datetime.now(UTC) - timedelta(days=30)
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "insert into refresh_tokens (id, user_id, family_id, token_hash, expires_at) "
                "select gen_random_uuid(), id, gen_random_uuid(), 'old', :t from users"
            ),
            {"t": old},
        )
        await conn.execute(
            text(
                "insert into auth_challenges (id, email, purpose, code_hash, expires_at) "
                "values (gen_random_uuid(), 'x@y.com', 'verify_email', 'h', :t)"
            ),
            {"t": old},
        )
    async with SessionLocal() as db:
        out = await cleanup_expired(db)
    assert out == {"refresh_tokens": 1, "codes": 1}
    async with SessionLocal() as db:
        assert await db.scalar(select(func.count()).select_from(RefreshToken)) == 1
        assert await db.scalar(select(func.count()).select_from(AuthChallenge)) == 1


async def test_worker_round_runs_every_job(storage: LocalStorage) -> None:
    out = await run_once()
    assert set(out) == {
        "cleanup",
        "media",
        "rooms",
        "voice",
        "space_asks",
        "unconfirmed",
        "left",
        "taken_down",
        "report_copies",
        "letter_links",
        "files_moved",
        "updates",
        "sends",
        "trusted_devices",
        "known_devices",
        "problems",
        "team_log",
    }
    assert out["media"]["abandoned"] == 0


async def test_one_person_cant_read_without_end(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from tests.helpers import bearer

    a, b = bearer(await signup(client, 1)), bearer(await signup(client, 2))
    monkeypatch.setattr(get_settings(), "person_requests_per_minute", 5)
    got = [(await client.get("/v1/me", headers=a)).status_code for _ in range(7)]
    assert got == [200] * 5 + [429] * 2
    assert (await client.get("/v1/me", headers=b)).status_code == 200  # nobody else is held up
