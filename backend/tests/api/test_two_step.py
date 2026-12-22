"""Two-step sign-in for the team: closed until it's set up, asked for at sign-in, and what a lost phone needs."""

import re
import time
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update

from app.config import get_settings
from app.db import SessionLocal
from app.mailer import ConsoleMailer
from app.modules.accounts.models import BackupCode, RefreshToken, TrustedDevice, TwoStep
from app.security import totp
from tests.api.test_team import make_staff
from tests.helpers import PASSWORD, bearer, signup

pytestmark = pytest.mark.usefixtures("seeded")
P = "/v1/auth/two-step"


@pytest.fixture(autouse=True)
def _on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "team_two_step", True)


async def forget_last_code() -> None:
    """A code works once; in real life the next one is 30 seconds away."""
    async with SessionLocal() as db:
        await db.execute(update(TwoStep).values(last_step=0))
        await db.commit()


async def digits(secret: str) -> str:
    await forget_last_code()
    return totp.code_at(secret, int(time.time() // 30))


async def set_up(client: httpx.AsyncClient, n: int = 1) -> tuple[dict[str, str], str, list[str]]:
    data = await signup(client, n)
    await make_staff(data)
    h = bearer(data)
    started = (await client.post(f"{P}/start", headers=h, json={})).json()
    r = await client.post(f"{P}/confirm", headers=h, json={"code": await digits(started["secret"])})
    assert r.status_code == 200, r.text
    return bearer(r.json()["auth"]), started["secret"], r.json()["codes"]


async def login(client: httpx.AsyncClient, n: int = 1) -> dict[str, Any]:
    body = {"email": f"person{n}@example.com", "password": PASSWORD}
    r = await client.post("/v1/auth/login", json=body)
    assert r.status_code == 200, r.text
    return dict(r.json())


async def test_the_team_page_waits_for_it(client: httpx.AsyncClient, mailer: ConsoleMailer) -> None:
    data = await signup(client, 1)
    await make_staff(data)
    h = bearer(data)
    r = await client.get("/v1/admin/team", headers=h)
    assert (r.status_code, r.json()["error"]["code"]) == (403, "two_step_setup")
    # nor what the team can do elsewhere: any space is someone else's
    assert (await client.delete("/v1/spaces/night-owls", headers=h)).status_code in (403, 404)

    started = (await client.post(f"{P}/start", headers=h, json={})).json()
    assert (
        started["uri"].startswith("otpauth://totp/Niamind") and started["secret"] in started["uri"]
    )
    assert len(started["qr"]) == len(started["qr"][0])
    wrong = await client.post(f"{P}/confirm", headers=h, json={"code": "000000"})
    assert wrong.json()["error"]["code"] == "two_step_wrong"
    r = await client.post(f"{P}/confirm", headers=h, json={"code": await digits(started["secret"])})
    assert len(r.json()["codes"]) == 10
    assert (await client.get("/v1/me", headers=h)).status_code == 401  # signed out everywhere else
    h = bearer(r.json()["auth"])
    (me,) = (await client.get("/v1/admin/team", headers=h)).json()
    assert me["two_step"] is True
    assert (await client.get(P, headers=h)).json() == {"on": True, "open": True, "codes_left": 10}
    assert mailer.outbox[-1].subject == "Two-step sign-in is on"
    # a page left open keeps working after its token is renewed
    fresh = (await client.post("/v1/auth/refresh")).json()
    assert (await client.get("/v1/admin/team", headers=bearer(fresh))).status_code == 200


async def test_others_never_see_it(client: httpx.AsyncClient) -> None:
    h = bearer(await signup(client, 1))
    assert (await client.get(P, headers=h)).status_code == 404
    assert (await client.post(f"{P}/start", headers=h, json={})).status_code == 404
    assert "access_token" in await login(client, 1)


async def test_signing_in_asks_for_the_code(client: httpx.AsyncClient) -> None:
    _, secret, _ = await set_up(client)
    client.cookies.clear()
    assert await login(client) == {"two_step": True}
    assert (await client.post("/v1/auth/refresh")).status_code == 401  # not signed in yet
    code = await digits(secret)
    r = await client.post(f"{P}/sign-in", json={"code": f"{code[:3]} {code[3:]}"})
    assert r.status_code == 200
    assert (await client.get("/v1/admin/team", headers=bearer(r.json()))).status_code == 200
    # the code, and the step before it, are both used up
    assert await login(client) == {"two_step": True}  # this device isn't trusted
    again = await client.post(f"{P}/sign-in", json={"code": code})
    assert again.json()["error"]["code"] == "two_step_wrong"


async def test_a_code_without_the_password_is_nothing(client: httpx.AsyncClient) -> None:
    _, secret, codes = await set_up(client)
    client.cookies.clear()
    for code in (await digits(secret), codes[0]):
        r = await client.post(f"{P}/sign-in", json={"code": code})
        assert (r.status_code, r.json()["error"]["code"]) == (400, "two_step_start_over")


async def test_a_trusted_device_is_not_asked_for_30_days(client: httpx.AsyncClient) -> None:
    _, secret, _ = await set_up(client)
    client.cookies.clear()
    await login(client)
    await client.post(f"{P}/sign-in", json={"code": await digits(secret), "trust": True})
    await client.post("/v1/auth/logout")
    data = await login(client)
    assert (await client.get("/v1/admin/team", headers=bearer(data))).status_code == 200

    long_ago = datetime.now(UTC) - timedelta(days=31)
    async with SessionLocal() as db:
        await db.execute(update(TrustedDevice).values(created_at=long_ago))
        await db.execute(update(RefreshToken).values(two_step_at=long_ago))
        await db.commit()
    # still signed in after 30 days, but the Team page asks again
    data = (await client.post("/v1/auth/refresh")).json()
    r = await client.get("/v1/admin/team", headers=bearer(data))
    assert r.json()["error"]["code"] == "two_step_again"
    assert (await client.get("/v1/me", headers=bearer(data))).status_code == 200
    r = await client.post(f"{P}/again", headers=bearer(data), json={"code": await digits(secret)})
    assert (await client.get("/v1/admin/team", headers=bearer(r.json()))).status_code == 200
    assert await login(client) == {"two_step": True}


async def test_backup_codes_work_once_and_you_are_told(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    h, secret, codes = await set_up(client)
    async with SessionLocal() as db:
        kept = list(await db.scalars(select(BackupCode.code_hash)))
    assert not set(kept) & set(codes)  # only scrambled ones are kept
    await login(client)
    r = await client.post(f"{P}/sign-in", json={"code": codes[0].upper().replace("-", " ")})
    assert r.status_code == 200
    assert "backup code was used" in mailer.outbox[-1].subject
    assert re.search(r"You have 9 left", mailer.outbox[-1].body)
    await login(client)
    assert (await client.post(f"{P}/sign-in", json={"code": codes[0]})).status_code == 400

    # new ones need the app itself, and end the old ones
    h = bearer(r.json())
    assert (await client.post(f"{P}/codes", headers=h, json={"code": codes[1]})).status_code == 400
    r = await client.post(f"{P}/codes", headers=h, json={"code": await digits(secret)})
    assert len(r.json()["codes"]) == 10
    await login(client)
    assert (await client.post(f"{P}/sign-in", json={"code": codes[2]})).status_code == 400
    r = await client.post(f"{P}/sign-in", json={"code": r.json()["codes"][0]})
    assert r.status_code == 200


async def test_guessing_stops_after_five(client: httpx.AsyncClient) -> None:
    _, secret, _ = await set_up(client)
    await login(client)
    for _ in range(5):
        assert (await client.post(f"{P}/sign-in", json={"code": "000000"})).status_code == 400
    r = await client.post(f"{P}/sign-in", json={"code": await digits(secret)})
    assert r.status_code == 429


async def test_moving_to_a_new_phone(client: httpx.AsyncClient) -> None:
    h, old, codes = await set_up(client)
    r = await client.post(f"{P}/start", headers=h, json={})
    assert r.json()["error"]["code"] == "two_step_wrong"  # not without a code from the old one
    new = (await client.post(f"{P}/start", headers=h, json={"code": codes[0]})).json()["secret"]
    r = await client.post(f"{P}/confirm", headers=h, json={"code": await digits(new)})
    assert r.json()["codes"] == []  # the backup codes you have still work
    await login(client)
    assert (await client.post(f"{P}/sign-in", json={"code": await digits(old)})).status_code == 400
    assert (await client.post(f"{P}/sign-in", json={"code": await digits(new)})).status_code == 200


async def test_a_teammate_resets_it(client: httpx.AsyncClient, mailer: ConsoleMailer) -> None:
    a, secret, codes = await set_up(client, 1)
    b, _, _ = await set_up(client, 2)
    url = "/v1/admin/team/quiet_fox2/two-step/reset"
    assert (await client.post(url, headers=a, json={"code": codes[0]})).status_code == 400
    r = await client.post(url, headers=a, json={"code": await digits(secret)})
    assert r.status_code == 204
    assert mailer.outbox[-1].to == "person2@example.com"
    assert (await client.get("/v1/me", headers=b)).status_code == 401
    data = await login(client, 2)
    r = await client.get("/v1/admin/team", headers=bearer(data))
    assert r.json()["error"]["code"] == "two_step_setup"
    # yourself, or someone off the team: no
    r = await client.post(url.replace("2/", "1/"), headers=a, json={"code": await digits(secret)})
    assert r.status_code == 404


async def test_leaving_the_team_ends_it(client: httpx.AsyncClient) -> None:
    a, _, _ = await set_up(client, 1)
    b, _, _ = await set_up(client, 2)
    assert (await client.delete("/v1/admin/team/quiet_fox2", headers=a)).status_code == 204
    assert "access_token" in await login(client, 2)
    # and if they come back, the old session doesn't open it
    await client.post("/v1/admin/team", headers=a, json={"handle": "quiet_fox2"})
    r = await client.get("/v1/admin/team", headers=b)
    assert r.json()["error"]["code"] == "two_step_setup"
