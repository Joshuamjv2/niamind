"""Emojis people make: your library, adding someone else's, your own names, and taking one down."""

from typing import Any

import httpx
import pytest

from app.modules.emojis import service
from app.modules.emojis.words import TOKEN, plain, tidy_name
from app.modules.media.storage import LocalStorage
from tests.api.test_circle import friends
from tests.api.test_media import upload
from tests.api.test_private import me
from tests.api.test_rooms import open_room, person
from tests.api.test_safety import staff
from tests.helpers import bearer, make_image, signup

pytestmark = pytest.mark.usefixtures("seeded")
Headers = dict[str, str]
E = "/v1/emojis"


async def make(client: httpx.AsyncClient, h: Headers, name: str = "Rolex") -> dict[str, Any]:
    photo = await upload(client, h, make_image(size=(256, 256)))
    r = await client.post(E, headers=h, json={"media_id": photo["id"], "name": name})
    assert r.status_code == 201, r.text
    out: dict[str, Any] = r.json()
    return out


async def mine(client: httpx.AsyncClient, h: Headers) -> dict[str, Any]:
    out: dict[str, Any] = (await client.get(E, headers=h)).json()
    return out


async def names(client: httpx.AsyncClient, h: Headers) -> list[str]:
    return [e["name"] for e in (await mine(client, h))["emojis"]]


def test_names_and_text() -> None:
    assert tidy_name("  Mama’s  Tea! ") == "mamas-tea"
    assert tidy_name("Čaj_2") == "čaj-2"
    assert tidy_name("🙂 :~") == ""
    assert len(tidy_name("a" * 60)) == 24
    assert plain("Who’s in? :mamas-tea~k3f9a2: at 5:30") == "Who’s in? :mamas-tea: at 5:30"
    assert TOKEN.fullmatch(":čaj-2~abcdef:")


async def test_make_one_and_others_can_add_it_under_their_own_name(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a, b = bearer(await signup(client, 1)), bearer(await signup(client, 2))
    one = await make(client, a)
    assert (one["name"], one["mine"], one["saved"]) == ("rolex", True, True)
    assert (await make(client, a))["name"] == "rolex-2"  # two can't share a name

    find = f"{E}/find?code={one['code']}&code=zzzzzz"
    (seen,) = (await client.get(find, headers=b)).json()
    assert (seen["name"], seen["mine"], seen["saved"]) == ("rolex", False, False)
    assert await names(client, b) == []

    for _ in range(2):  # twice is the same as once
        assert (await client.post(f"{E}/{one['code']}/save", headers=b)).status_code == 200
    r = await client.patch(f"{E}/{one['code']}", headers=b, json={"name": "breakfast"})
    assert r.json()["name"] == "breakfast"
    assert await names(client, b) == ["breakfast"]
    assert await names(client, a) == ["rolex-2", "rolex"]  # the maker's name stays
    taken = await client.patch(f"{E}/{one['code']}", headers=a, json={"name": "rolex-2"})
    assert taken.json()["error"]["code"] == "name_taken"

    # taking it out of your library leaves it for everyone else
    await client.delete(f"{E}/{one['code']}", headers=b)
    assert await names(client, b) == []
    assert (await client.get(find, headers=b)).json()
    # the maker deleting it takes it from everyone, picture too
    await client.post(f"{E}/{one['code']}/save", headers=b)
    files = len(list(storage.root.rglob("*.webp")))
    await client.delete(f"{E}/{one['code']}", headers=a)
    assert (await client.get(find, headers=b)).json() == []
    assert await names(client, b) == []
    assert len(list(storage.root.rglob("*.webp"))) < files


async def test_only_your_own_ready_photo_and_a_real_name(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a, b = bearer(await signup(client, 1)), bearer(await signup(client, 2))
    photo = await upload(client, a, make_image(size=(256, 256)))
    body = {"media_id": photo["id"], "name": "mine"}
    assert (await client.post(E, headers=b, json=body)).status_code == 404
    assert (await client.post(E, headers=a, json={**body, "name": "!!"})).status_code == 422
    assert (await client.post(E, headers=a, json=body)).status_code == 201
    again = await client.post(E, headers=a, json={**body, "name": "twice"})
    assert again.json()["error"]["code"] == "media_in_use"
    # a photo behind an emoji can't be deleted from under it
    assert (await client.delete(f"/v1/media/{photo['id']}", headers=a)).status_code == 409


async def test_a_library_is_only_so_big(
    client: httpx.AsyncClient, storage: LocalStorage, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "MOST", 1)
    a, b = bearer(await signup(client, 1)), bearer(await signup(client, 2))
    one = await make(client, a)
    await make(client, b)
    full = await client.post(f"{E}/{one['code']}/save", headers=b)
    assert full.json()["error"]["code"] == "library_full"


async def test_your_own_names_for_the_usual_ones(client: httpx.AsyncClient) -> None:
    a, b = bearer(await signup(client, 1)), bearer(await signup(client, 2))
    put = {"emoji": "🍵", "name": "Mama's tea"}
    assert (await client.put(f"{E}/names", headers=a, json=put)).status_code == 204
    assert (await mine(client, a))["names"] == {"🍵": "mamas-tea"}
    assert (await mine(client, b))["names"] == {}
    await client.put(f"{E}/names", headers=a, json={"emoji": "🍵", "name": ""})
    assert (await mine(client, a))["names"] == {}
    bad = await client.put(f"{E}/names", headers=a, json={"emoji": "tea", "name": "x"})
    assert bad.status_code == 422


async def test_the_team_can_take_a_reported_one_down_everywhere(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    team = await staff(client, 9)
    a, b = bearer(await signup(client, 1)), bearer(await signup(client, 2))
    one = await make(client, a)
    await client.post(f"{E}/{one['code']}/save", headers=b)
    said = {"kind": "emoji", "id": one["id"], "reason": "unkind"}
    assert (await client.post("/v1/reports", headers=b, json=said)).status_code == 204
    assert (
        await client.get(f"{E}/find?code={one['code']}", headers=b)
    ).json() == []  # hidden for you
    assert await names(client, b) == []
    (g,) = (await client.get("/v1/admin/reports", headers=team)).json()
    assert (g["kind"], g["excerpt"]) == ("emoji", f":rolex~{one['code']}:")
    r = await client.post(f"/v1/admin/reports/emoji/{one['id']}/remove", headers=team)
    assert r.status_code == 204, r.text
    assert (await names(client, a), await names(client, b)) == ([], [])
    log = (await client.get("/v1/admin/log", headers=team)).json()["actions"]
    assert log[0]["did"].startswith("removed an emoji by ")


async def test_deleting_an_account_takes_its_emojis(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    team = await staff(client, 9)
    data = await signup(client, 1)
    a, b = bearer(data), bearer(await signup(client, 2))
    one = await make(client, a)
    await client.post(f"{E}/{one['code']}/save", headers=b)
    handle = data["user"]["handle"]
    assert (await client.delete(f"/v1/admin/people/{handle}", headers=team)).status_code == 204
    assert await names(client, b) == []


async def test_emojis_on_a_room_message(client: httpx.AsyncClient, storage: LocalStorage) -> None:
    a, b = await person(client, 1, "night-owls"), await person(client, 2, "night-owls")
    c = await person(client, 3, "night-owls")
    rid = await open_room(client, a)
    msg = (await client.post("/v1/me/room/messages", headers=a, json={"text": "Tea?"})).json()["id"]
    for h in (b, c):
        await client.post(f"/v1/rooms/{rid}/join", headers=h)

    async def put(h: Headers, emoji: str, on: bool = True) -> httpx.Response:
        url = f"/v1/me/room/messages/{msg}/reaction"
        return await client.put(url, headers=h, json={"emoji": emoji, "on": on})

    async def on(h: Headers) -> list[tuple[str, bool, int]]:
        said = (await client.get(f"/v1/rooms/{rid}", headers=h)).json()["messages"]
        return [(r["emoji"], r["mine"], len(r["by"])) for r in said[0]["reactions"]]

    assert (await put(b, "🍵")).json()["error"]["code"] == "listening"
    await client.post("/v1/me/room/speak", headers=b)
    one = await make(client, b)
    token = f":rolex~{one['code']}:"
    for e in ("🍵", "🍵", token):
        assert (await put(b, e)).status_code == 204
    await put(a, "🍵")
    assert await on(a) == [("🍵", True, 2), (token, False, 1)]
    await put(a, "🍵", False)
    assert await on(a) == [("🍵", False, 1), (token, False, 1)]
    assert (await put(a, "nice")).status_code == 422
    assert (await put(a, ":gone~zzzzzz:")).status_code == 404
    await put(b, "🙏")
    assert (await put(b, "🔥")).json()["error"]["code"] == "enough"  # three each


async def test_a_letter_opened_with_no_account_brings_its_pictures(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a = bearer(await signup(client, 1))
    one = await make(client, a)
    body = f"Lunch :rolex~{one['code']}: and :gone~zzzzzz:"
    r = await client.post("/v1/letter-links", headers=a, json={"name": "Jackson", "body": body})
    seen = (await client.post(f"/v1/open-letters/{r.json()['url'].rsplit('/', 1)[1]}")).json()
    (pic,) = seen["emojis"]
    assert (pic["code"], pic["url"], pic["mine"]) == (one["code"], one["url"], False)


async def test_send_one_to_a_friend_once(client: httpx.AsyncClient, storage: LocalStorage) -> None:
    a, b, c = [await person(client, n, "night-owls") for n in (1, 2, 3)]
    a_id, b_id, c_id = [await me(client, h) for h in (a, b, c)]
    await friends(client, (a, a_id), (b, b_id))
    one = await make(client, a)
    send = f"{E}/{one['code']}/send"

    async def told(h: Headers) -> list[dict[str, Any]]:
        got = (await client.get("/v1/updates", headers=h)).json()["items"]
        return [u["data"] for u in got if u["kind"] == "emoji_sent"]

    assert (await client.post(send, headers=a, json={"to": [c_id]})).status_code == 403
    for _ in range(2):  # twice is the same as once
        assert (await client.post(send, headers=a, json={"to": [b_id]})).status_code == 204
    (got,) = await told(b)
    assert (got["emoji"], got["name"], bool(got["who"])) == (one["code"], "rolex", True)
    assert (await client.get(f"{E}/{one['code']}/sent", headers=a)).json() == {"people": [b_id]}
    # deleted by its maker: nothing left to add
    await client.delete(f"{E}/{one['code']}", headers=a)
    assert await told(b) == []
