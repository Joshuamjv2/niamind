"""Someone's journal in their account: kept, sealed, locked if they like, and nobody else's business."""

import base64
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.mailer import ConsoleMailer
from app.modules.journal import locking, service
from app.modules.journal.models import JournalCopy, JournalEntry, JournalItem
from app.modules.media.storage import LocalStorage
from tests.api.test_circle import person as someone
from tests.api.test_safety import staff
from tests.helpers import PASSWORD, code_from

pytestmark = pytest.mark.usefixtures("seeded", "storage")
J = "/v1/journal"
E = f"{J}/entries"
SOUND = b"\x1aE\xdf\xa3" + b"not really a recording" * 50
Headers = dict[str, str]


def page(entry_id: str, text: str | None, kind: str = "journal") -> dict[str, Any]:
    row = None if text is None else {"id": entry_id, "date": 1, "text": text}
    return {"id": entry_id, "kind": kind, "row": row}


async def save(client: httpx.AsyncClient, h: Headers, *pages: dict[str, Any], **over: Any) -> Any:
    r = await client.put(E, headers=h, json={"entries": list(pages), **over})
    assert r.status_code == 200, r.text
    return r.json()


async def pull(client: httpx.AsyncClient, h: Headers, since: int = 0) -> list[Any]:
    r = await client.get(f"{E}?since={since}", headers=h)
    assert r.status_code == 200, r.text
    return [(e["id"], (e["row"] or {}).get("text")) for e in r.json()["entries"]]


def files(storage: LocalStorage) -> list[bytes]:
    return [p.read_bytes() for p in (storage.root / "public").rglob("*.bin") if p.is_file()]


async def me(client: httpx.AsyncClient, n: int = 1) -> Headers:
    return (await someone(client, n, "night-owls"))[0]


async def test_kept_changed_and_removed(client: httpx.AsyncClient) -> None:
    a, b = await me(client), await me(client, 2)
    assert (await client.get(J, headers=a)).json() == {
        "lock": False,
        "open": True,
        "old_copy": None,
    }
    assert await save(client, a, page("p1", "one"), page("p2", "two")) == {"before": 0, "seq": 2}
    assert await pull(client, a) == [("p1", "one"), ("p2", "two")]
    await save(client, a, page("p1", "one, again"))
    await save(client, a, page("p2", None), page("never", None))
    assert await pull(client, a, since=2) == [("p1", "one, again"), ("p2", None)]
    # the same name in someone else's journal is someone else's page
    assert await pull(client, b) == []
    await save(client, b, page("p1", "hers"))
    assert await pull(client, a) == [("p1", "one, again"), ("p2", None)]
    assert (await client.get(E)).status_code == 401


async def test_the_database_alone_cannot_be_read(client: httpx.AsyncClient) -> None:
    a = await me(client)
    await save(client, a, page("p1", "dear diary"))
    async with SessionLocal() as db:
        body = (await db.scalars(select(JournalEntry.body))).one()
    assert body is not None and b"diary" not in body


async def test_bringing_old_pages_in_never_undoes_anything(client: httpx.AsyncClient) -> None:
    a = await me(client)
    await save(client, a, page("p1", "newer"), page("p2", "x"))
    await save(client, a, page("p2", None))
    await save(client, a, page("p1", "older"), page("p2", "x"), page("p3", "old"), keep=True)
    assert await pull(client, a) == [("p1", "newer"), ("p2", None), ("p3", "old")]


async def test_recordings(client: httpx.AsyncClient, storage: LocalStorage) -> None:
    a, b = await me(client), await me(client, 2)
    url = f"{J}/recordings/v1"
    r = await client.put(f"{url}?secs=7&date=5", headers=a, content=SOUND)
    assert r.status_code == 200, r.text
    (kept,) = files(storage)
    assert b"really" not in kept
    got = await client.get(url, headers=a)
    assert got.content == SOUND and got.headers["content-type"].startswith("audio/")
    assert (await client.get(url, headers=b)).status_code == 404
    (e,) = (await client.get(E, headers=a)).json()["entries"]
    assert (e["kind"], e["row"]["secs"], e["row"]["date"]) == ("voices", 7, 5)
    # bringing it in twice keeps the first; not a recording: refused; removed: the file goes too
    await client.put(f"{url}?secs=7&date=5&keep=true", headers=a, content=SOUND + b"z")
    assert (await client.get(url, headers=a)).content == SOUND
    r = await client.put(f"{J}/recordings/v2?secs=7&date=5", headers=a, content=b"<html>")
    assert r.status_code == 415
    await save(client, a, page("v1", None, "voices"))
    assert files(storage) == [] and (await client.get(url, headers=a)).status_code == 404


async def test_a_lock_of_their_own(client: httpx.AsyncClient) -> None:
    a = await me(client)
    await save(client, a, page("p1", "one"))
    assert (await client.put(f"{J}/lock", headers=a, json={"word": "tea"})).status_code == 422
    r = await client.put(f"{J}/lock", headers=a, json={"word": "teas"})
    here = {**a, "X-Journal-Key": r.json()["key"]}
    assert await pull(client, here) == [("p1", "one")]

    # another phone, or this one after a reload: nothing at all, until it's opened
    assert (await client.get(J, headers=a)).json()["open"] is False
    for r in (
        await client.get(E, headers=a),
        await client.put(E, headers=a, json={"entries": [page("p2", "x")]}),
        await client.get(f"{J}/recordings/v1", headers=a),
        await client.put(f"{J}/lock", headers=a, json={"word": "mine now"}),
        await client.delete(f"{J}/lock", headers=a),
    ):
        assert (r.status_code, r.json()["error"]["code"]) == (423, "journal_locked")
    r = await client.post(f"{J}/open", headers=a, json={"word": "tears"})
    assert (r.status_code, r.json()["error"]["code"]) == (422, "wrong_word")
    there = {
        **a,
        "X-Journal-Key": (await client.post(f"{J}/open", headers=a, json={"word": "teas"})).json()[
            "key"
        ],
    }
    assert await pull(client, there) == [("p1", "one")]

    # someone else's key opens nothing of theirs
    b = await me(client, 2)
    other = (await client.put(f"{J}/lock", headers=b, json={"word": "hers"})).json()["key"]
    assert (await client.get(E, headers={**a, "X-Journal-Key": other})).status_code == 423

    # a new word closes it everywhere else
    r = await client.put(f"{J}/lock", headers=here, json={"word": "a new one"})
    assert (await client.get(E, headers=there)).status_code == 423
    here = {**a, "X-Journal-Key": r.json()["key"]}
    assert (await client.delete(f"{J}/lock", headers=here)).status_code == 204
    assert await pull(client, a) == [("p1", "one")]


async def test_guesses_run_out(client: httpx.AsyncClient) -> None:
    a = await me(client)
    await client.put(f"{J}/lock", headers=a, json={"word": "teas"})
    for _ in range(locking.GUESSES):
        r = await client.post(f"{J}/open", headers=a, json={"word": "0000"})
        assert r.status_code == 422
    r = await client.post(f"{J}/open", headers=a, json={"word": "teas"})
    assert r.status_code == 429


async def test_forgetting_it(client: httpx.AsyncClient, mailer: ConsoleMailer) -> None:
    a = await me(client)
    await save(client, a, page("p1", "one"))
    await client.put(f"{J}/lock", headers=a, json={"word": "teas"})
    url = f"{J}/forgot"
    r = await client.post(url, headers=a, json={"password": "not my password"})
    assert r.json()["error"]["code"] == "invalid_credentials"
    assert (await client.post(url, headers=a, json={})).status_code == 400
    assert (await client.post(url, headers=a, json={"password": PASSWORD})).status_code == 204
    assert await pull(client, a) == [("p1", "one")]

    await client.put(f"{J}/lock", headers=a, json={"word": "teas"})
    assert (await client.post(f"{url}/code", headers=a)).status_code == 204
    code = code_from(mailer.outbox[-1].body)
    assert (await client.post(url, headers=a, json={"code": "000000"})).status_code == 400
    assert (await client.post(url, headers=a, json={"code": code})).status_code == 204
    assert (await client.get(J, headers=a)).json()["lock"] is False


async def test_limits(client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    a = await me(client)
    r = await client.put(E, headers=a, json={"entries": [page("../x", "x")]})
    assert r.status_code == 422
    monkeypatch.setattr(service, "ROW_MAX", 100)
    r = await client.put(E, headers=a, json={"entries": [page("p1", "x" * 200)]})
    assert (r.status_code, r.json()["error"]["code"]) == (413, "too_big")
    monkeypatch.setattr(service, "COUNT_MAX", 1)
    await save(client, a, page("p1", "x"))
    r = await client.put(E, headers=a, json={"entries": [page("p2", "x")]})
    assert (r.status_code, r.json()["error"]["code"]) == (413, "journal_full")
    monkeypatch.setattr(service, "PAGE", 1)
    monkeypatch.setattr(service, "COUNT_MAX", 10)
    await save(client, a, page("p2", "y"))
    got = (await client.get(E, headers=a)).json()
    assert len(got["entries"]) == 1 and got["more"] is True


async def test_deleting_the_account_takes_it_all(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a, who = await someone(client, 1, "night-owls")
    await client.put(f"{J}/recordings/v1?secs=1&date=1", headers=a, content=SOUND)
    await old_copy(who, storage)
    team = await staff(client, 9)
    assert (await client.delete("/v1/admin/people/quiet_fox1", headers=team)).status_code == 204
    assert files(storage) == []
    async with SessionLocal() as db:
        assert (await db.scalars(select(JournalEntry))).all() == []


async def old_copy(who: str, storage: LocalStorage) -> str:
    """As an older version of the app left it."""
    user = uuid.UUID(who)
    await storage.write_public("journal/old.bin", b"big, locked", "application/octet-stream")
    async with SessionLocal() as db:
        c = JournalCopy(user_id=user, salt="c2", rounds=600_000, wrapped="dw", sealed_code="Yw")
        db.add(c)
        await db.flush()
        db.add(JournalItem(user_id=user, id="p1", seq=1, data=b"locked", size=6))
        db.add(JournalItem(user_id=user, id="v1", seq=2, key="journal/old.bin", size=11))
        await db.commit()
        return str(c.id)


async def test_an_old_copy_waits_to_be_opened_once_more(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a, who = await someone(client, 1, "night-owls")
    b = await me(client, 2)
    c = await old_copy(who, storage)
    found = (await client.get(J, headers=a)).json()["old_copy"]
    assert (found["id"], found["items"], found["salt"]) == (c, 2, "c2")
    got = (await client.get(f"{J}/{c}/items", headers=a)).json()["items"]
    assert base64.b64decode(got[0]["data"]) == b"locked" and got[1]["big"] is True
    assert (await client.get(f"{J}/{c}/items/v1/data", headers=a)).content == b"big, locked"
    assert (await client.get(f"{J}/{c}/items", headers=b)).status_code == 404
    assert (await client.delete(f"{J}/{c}", headers=b)).status_code == 404
    assert (await client.delete(f"{J}/{c}", headers=a)).status_code == 204
    assert files(storage) == []
    assert (await client.get(J, headers=a)).json()["old_copy"] is None
