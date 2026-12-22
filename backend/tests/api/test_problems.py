"""What broke: caught, written down without anything of anyone's, emailed at a sane pace, and fixed."""

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update

from app.db import SessionLocal
from app.mailer import ConsoleMailer
from app.modules.posts import service as posts
from app.modules.problems import catch, service, words
from app.modules.problems.models import Problem
from tests.api.test_team import make_staff
from tests.helpers import bearer, signup

A = "/v1/admin/problems"
CRASH = {"screen": "/_app/rooms/$id", "error": "TypeError", "message": "x is undefined"}


@pytest.fixture(autouse=True)
def _listening() -> None:
    catch.listen()
    catch.catcher.take()


@pytest.fixture
async def team(client: httpx.AsyncClient) -> dict[str, str]:
    data = await signup(client, 1)
    await make_staff(data)
    return bearer(data)


async def rows() -> list[Problem]:
    async with SessionLocal() as db:
        return list(await db.scalars(select(Problem)))


async def tell(mailer: ConsoleMailer, minutes: float = 3) -> bool | None:
    async with SessionLocal() as db:
        return await service.tell_team(db, mailer, datetime.now(UTC) + timedelta(minutes=minutes))


def breaks(monkeypatch: pytest.MonkeyPatch, exc: Exception) -> None:
    async def boom(*_: Any, **__: Any) -> None:
        raise exc

    monkeypatch.setattr(posts, "feed", boom)


async def test_an_error_nobody_expected_is_a_plain_answer_and_one_problem(
    client: httpx.AsyncClient, team: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    breaks(monkeypatch, ValueError("my secret diary, kito@example.com"))
    for _ in range(3):
        r = await client.get("/v1/feed", headers={**team, "Origin": "http://localhost:5173"})
        assert r.status_code == 500
        assert r.json()["error"]["code"] == "server_error"
        assert (
            "access-control-allow-origin" in r.headers
        )  # or the app would see only "no connection"
    await service.flush()
    (p,) = await rows()
    assert (p.title, p.times, p.source) == ("The feed failed", 3, "server")
    assert "GET /v1/feed" in p.detail and "ValueError" in p.detail
    assert "secret" not in p.detail and "kito" not in p.detail


async def test_messages_are_kept_only_when_they_cannot_hold_what_people_wrote(
    client: httpx.AsyncClient, team: dict[str, str]
) -> None:
    async with SessionLocal() as db:
        try:
            await db.execute(update(Problem).values(title=None).where(Problem.id == None))  # noqa: E711
            await db.execute(select(Problem.id).where(Problem.times == 2**70))
        except Exception as e:
            assert "118059" not in catch._said(e)
    assert catch._said(ConnectionError("no answer from kito@example.com")).endswith("from …")
    assert catch._said(KeyError("dear diary")) == "KeyError"


async def test_answers_we_mean_to_give_are_not_problems(
    client: httpx.AsyncClient, team: dict[str, str]
) -> None:
    assert (await client.get("/v1/posts/nope", headers=team)).status_code in (404, 422)
    logging.getLogger("uvicorn.error").error("not ours")
    assert catch.catcher.take() == []


async def test_the_team_is_emailed_once_then_at_most_every_hour(
    client: httpx.AsyncClient, team: dict[str, str], mailer: ConsoleMailer
) -> None:
    log = logging.getLogger("niamind.worker")

    async def backup_fails() -> None:
        try:
            raise ConnectionError("no route")
        except ConnectionError:
            log.exception("database backup failed; trying again next round")
        await service.flush()

    mailer.outbox.clear()
    await backup_fails()
    assert await tell(mailer, 1) is None  # wait a moment: they rarely come alone
    assert await tell(mailer) is True
    (mail,) = mailer.outbox
    assert mail.subject == "Niamind: the backup failed"
    assert "Once, " in mail.body and "ConnectionError" not in mail.body
    assert await tell(mailer, 4) is None

    await backup_fails()
    assert await tell(mailer, 30) is None
    assert await tell(mailer, 70) is True
    assert "Still happening" in (mailer.outbox[-1].html or "")
    assert "2 times" in mailer.outbox[-1].body
    assert await tell(mailer, 200) is None  # it stopped: nothing more to say


async def test_fixed_comes_back_as_new_if_it_happens_again(
    client: httpx.AsyncClient, team: dict[str, str], mailer: ConsoleMailer
) -> None:
    for _ in range(2):
        assert (await client.post("/v1/problems", json=CRASH)).status_code == 204
    await tell(mailer)
    (p,) = (await client.get(A, headers=team)).json()["to_look_at"]
    assert (p["title"], p["times"], p["source"]) == ("The room screen crashed", 2, "app")
    assert (await client.post(f"{A}/{p['id']}/fixed", headers=team)).status_code == 204
    assert (await client.post(f"{A}/{p['id']}/fixed", headers=team)).status_code == 404
    out = (await client.get(A, headers=team)).json()
    assert out["to_look_at"] == [] and out["fixed"][0]["by"]

    await client.post("/v1/problems", json=CRASH)
    out = (await client.get(A, headers=team)).json()
    assert out["to_look_at"][0]["times"] == 1 and out["fixed"] == []
    mailer.outbox.clear()
    assert await tell(mailer, 20) is True
    assert "Something broke" in (mailer.outbox[-1].html or "")


async def test_a_crash_keeps_nothing_quoted_and_has_ceilings(
    client: httpx.AsyncClient, team: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    said = 'Unexpected token d, "dear diary, "x" today" is not valid JSON'
    await client.post("/v1/problems", json={**CRASH, "message": said})
    (p,) = await rows()
    assert "diary" not in p.detail and "is not valid JSON" in p.detail
    r = await client.post("/v1/problems", json={**CRASH, "screen": "<b>hello</b>"})
    assert r.status_code == 422
    codes = [
        (await client.post("/v1/problems", json={**CRASH, "error": f"E{n}"})).status_code
        for n in range(12)
    ]
    assert codes[-1] == 429

    monkeypatch.setattr(service, "NEW_FROM_APPS", 1)
    monkeypatch.setattr("app.modules.problems.router.PER_ADDRESS", 1000)
    before = len(await rows())
    await client.post("/v1/problems", json={**CRASH, "error": "Another"})
    assert len(await rows()) == before


async def test_only_the_team_sees_them(client: httpx.AsyncClient, team: dict[str, str]) -> None:
    someone = bearer(await signup(client, 2))
    assert (await client.get(A, headers=someone)).status_code == 404
    assert (await client.get("/v1/admin/log", headers=someone)).status_code == 404


def test_plain_words() -> None:
    assert words.of_request("POST /v1/posts") == "Posting failed"
    assert words.of_request("POST /v1/posts/{post_id}/comments") == "Comments failed"
    assert words.of_request("GET /nowhere") == "A request failed"
    assert words.of_screen("/auth/login", True) == "The sign-in screen crashed"
    assert words.of_screen("/_app/album/", True) == "The album screen crashed"
    assert words.of_screen("/x/y", False) == "Something went wrong on the app"
