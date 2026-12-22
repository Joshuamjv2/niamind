"""The locked copy of a journal: kept, handed back, forgotten. The server never sees inside it."""

import base64
from typing import Any

import httpx
import pytest

from app.modules.journal import service
from app.modules.media.storage import LocalStorage
from tests.api.test_circle import person as someone
from tests.api.test_safety import staff
from tests.helpers import PASSWORD

pytestmark = pytest.mark.usefixtures("seeded", "storage")

LOCK = {"salt": "c2FsdA==", "rounds": 600_000, "wrapped": "d3JhcA==", "sealed_code": "Y29kZQ=="}


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


async def begin(client: httpx.AsyncClient, h: dict[str, str]) -> str:
    r = await client.post("/v1/journal", headers=h, json=LOCK)
    assert r.status_code == 201
    return str(r.json()["id"])


async def pull(client: httpx.AsyncClient, h: dict[str, str], c: str, since: int = 0) -> Any:
    return (await client.get(f"/v1/journal/{c}/items?since={since}", headers=h)).json()


def files(storage: LocalStorage) -> int:
    return len([p for p in (storage.root / "public").rglob("*.bin") if p.is_file()])


async def test_keep_change_and_remove(client: httpx.AsyncClient, storage: LocalStorage) -> None:
    a, _ = (await someone(client, 1, "night-owls"))[:2]
    assert (await client.get("/v1/journal", headers=a)).json() == {"copy": None}
    c = await begin(client, a)
    assert (await client.post("/v1/journal", headers=a, json=LOCK)).status_code == 409

    small = {"items": [{"id": "p1", "data": b64(b"locked-1")}, {"id": "p2", "data": b64(b"2")}]}
    r = (await client.post(f"/v1/journal/{c}/items", headers=a, json=small)).json()
    assert r == {"before": 0, "seq": 2, "seqs": {"p1": 1, "p2": 2}}
    big = b"x" * (service.SMALL + 1)
    r = (await client.put(f"/v1/journal/{c}/items/v1", headers=a, content=big)).json()
    assert r["seq"] == 3 and files(storage) == 1

    got = await pull(client, a, c)
    assert [(i["id"], i["big"]) for i in got["items"]] == [
        ("p1", False),
        ("p2", False),
        ("v1", True),
    ]
    assert base64.b64decode(got["items"][0]["data"]) == b"locked-1" and got["more"] is False
    assert (await client.get(f"/v1/journal/{c}/items/v1/data", headers=a)).content == big
    copy = (await client.get("/v1/journal", headers=a)).json()["copy"]
    assert (copy["items"], copy["seq"]) == (3, 3)

    # a new version replaces the file; removing leaves only word that it's gone
    await client.put(f"/v1/journal/{c}/items/v1", headers=a, content=big + b"y")
    assert files(storage) == 1
    gone = {"items": [{"id": "v1", "data": None}, {"id": "p1", "data": None}]}
    await client.post(f"/v1/journal/{c}/items", headers=a, json=gone)
    assert files(storage) == 0
    after = (await pull(client, a, c, since=3))["items"]
    assert [(i["id"], i["gone"], i["data"]) for i in after] == [
        ("v1", True, None),
        ("p1", True, None),
    ]
    assert (await client.get("/v1/journal", headers=a)).json()["copy"]["items"] == 1


async def test_nobody_else_gets_near_it(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    c = await begin(client, a[0])
    await client.post(
        f"/v1/journal/{c}/items", headers=a[0], json={"items": [{"id": "p1", "data": b64(b"z")}]}
    )
    mine = await begin(client, b[0])
    for h in (b[0], {}):
        for path in (f"/v1/journal/{c}/items", f"/v1/journal/{c}/items/p1/data"):
            assert (await client.get(path, headers=h)).status_code in (401, 404)
        assert (await client.delete(f"/v1/journal/{c}", headers=h)).status_code in (401, 404)
    # the same item name in someone else's journal is someone else's item
    assert (await pull(client, b[0], mine))["items"] == []
    assert (await client.get("/v1/journal", headers=b[0])).json()["copy"]["items"] == 0
    assert len((await pull(client, a[0], c))["items"]) == 1


async def test_new_code_then_stop_then_start_again(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a = (await someone(client, 1, "night-owls"))[0]
    c = await begin(client, a)
    await client.put(f"/v1/journal/{c}/items/v1", headers=a, content=b"x" * (service.SMALL + 1))
    new = {**LOCK, "salt": "bmV3"}
    assert (await client.put(f"/v1/journal/{c}/code", headers=a, json=new)).status_code == 204
    copy = (await client.get("/v1/journal", headers=a)).json()["copy"]
    assert (copy["salt"], copy["items"]) == ("bmV3", 1)

    assert (await client.delete(f"/v1/journal/{c}", headers=a)).status_code == 204
    assert files(storage) == 0
    again = await begin(client, a)
    assert again != c and (await pull(client, a, again))["items"] == []
    # a device still on the old copy is told, not quietly mixed in
    old = {"items": [{"id": "p1", "data": b64(b"z")}]}
    assert (await client.post(f"/v1/journal/{c}/items", headers=a, json=old)).status_code == 404


async def test_limits_and_bad_input(
    client: httpx.AsyncClient, storage: LocalStorage, monkeypatch: pytest.MonkeyPatch
) -> None:
    a = (await someone(client, 1, "night-owls"))[0]
    assert (
        await client.post("/v1/journal", headers=a, json={**LOCK, "rounds": 1000})
    ).status_code == 422  # a code that's quick to guess is refused
    c = await begin(client, a)
    url = f"/v1/journal/{c}/items"
    bad = {"items": [{"id": "../x", "data": b64(b"z")}]}
    assert (await client.post(url, headers=a, json=bad)).status_code == 422
    assert (await client.put(f"{url}/v1", headers=a, content=b"")).status_code == 422
    monkeypatch.setattr(service, "TOTAL_MAX", service.SMALL)
    r = await client.put(f"{url}/v1", headers=a, content=b"x" * (service.SMALL + 1))
    assert (r.status_code, r.json()["error"]["code"]) == (413, "journal_full")
    assert files(storage) == 0  # nothing left behind
    monkeypatch.setattr(service, "ITEM_MAX", 10)
    assert (await client.put(f"{url}/v1", headers=a, content=b"x" * 11)).status_code == 413


async def test_deleting_the_account_takes_the_copy(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a = (await someone(client, 1, "night-owls"))[0]
    c = await begin(client, a)
    await client.put(f"/v1/journal/{c}/items/v1", headers=a, content=b"x" * (service.SMALL + 1))
    team = await staff(client, 9)
    assert (await client.delete("/v1/admin/people/quiet_fox1", headers=team)).status_code == 204
    assert files(storage) == 0


async def test_the_password_as_a_spare_key(client: httpx.AsyncClient) -> None:
    a = (await someone(client, 1, "night-owls"))[0]
    c = await begin(client, a)
    url = f"/v1/journal/{c}/spare"
    spare = {"salt": "c3BhcmU=", "rounds": 600_000, "wrapped": "d3JhcDI="}

    async def kept() -> Any:
        return (await client.get("/v1/journal", headers=a)).json()["copy"]["spare"]

    assert await kept() is None
    r = await client.put(url, headers=a, json={**spare, "password": "not my password at all"})
    assert (r.status_code, r.json()["error"]["code"]) == (401, "invalid_credentials")
    assert await kept() is None
    r = await client.put(url, headers=a, json={**spare, "password": PASSWORD})
    assert r.status_code == 204 and await kept() == spare  # and never the password
    b = (await someone(client, 2, "night-owls"))[0]
    r = await client.put(url, headers=b, json={**spare, "password": PASSWORD})
    assert r.status_code == 404

    # a new code leaves it alone; a new password makes it useless, so it goes
    await client.put(f"/v1/journal/{c}/code", headers=a, json={**LOCK, "salt": "bmV3"})
    assert await kept() == spare
    r = await client.post(
        "/v1/auth/password/change",
        headers=a,
        json={"current_password": PASSWORD, "new_password": "a whole new passphrase 7"},
    )
    a = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert await kept() is None


async def test_guessing_the_password_there_is_slowed_down(client: httpx.AsyncClient) -> None:
    a = (await someone(client, 1, "night-owls"))[0]
    c = await begin(client, a)
    body = {
        "salt": "c3BhcmU=",
        "rounds": 600_000,
        "wrapped": "d3JhcDI=",
        "password": "wrong guess 1",
    }
    codes = [
        (await client.put(f"/v1/journal/{c}/spare", headers=a, json=body)).status_code
        for _ in range(7)
    ]
    assert codes[0] == 401 and codes[-1] == 429
