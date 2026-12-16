from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy import update

from app.config import get_settings
from app.db import SessionLocal
from app.modules.circle import service
from app.modules.circle.models import Letter
from tests.helpers import bearer, signup

pytestmark = pytest.mark.usefixtures("seeded")


async def person(client: httpx.AsyncClient, n: int, *spaces: str) -> tuple[dict[str, str], str]:
    h = bearer(await signup(client, n))
    for s in spaces:
        assert (await client.post(f"/v1/spaces/{s}/join", headers=h)).status_code == 200
    me = (await client.get("/v1/me", headers=h)).json()
    return h, me["id"]


async def friends(
    client: httpx.AsyncClient, a: tuple[dict[str, str], str], b: tuple[dict[str, str], str]
) -> None:
    assert (await client.post("/v1/circle/requests", headers=a[0], json={"to": b[1]})).json() == {
        "relation": "asked"
    }
    rid = (await client.get("/v1/circle", headers=b[0])).json()["requests"][0]["id"]
    assert (await client.post(f"/v1/circle/requests/{rid}/accept", headers=b[0])).status_code == 204


def letter(to: str, **over: object) -> dict[str, object]:
    return {
        "to": to,
        "body": "Dear you, the rain stopped.",
        "paper": "sky",
        "style": "hand",
        "signature": "M1 2 C3 4 5 6 7 8",
        **over,
    }


async def arrive_now() -> None:
    async with SessionLocal() as db:
        await db.execute(update(Letter).values(deliver_at=datetime.now(UTC) - timedelta(seconds=1)))
        await db.commit()


async def test_asking_needs_a_shared_space_and_accepting_makes_friends(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    c = await person(client, 3, "animals")
    r = await client.post("/v1/circle/requests", headers=a[0], json={"to": c[1]})
    assert r.status_code == 403
    assert (
        await client.get(f"/v1/people/{c[1]}", headers=a[0])
    ).status_code == 404  # strangers stay unseen
    assert (
        await client.post("/v1/circle/requests", headers=a[0], json={"to": a[1]})
    ).status_code == 422

    card = (await client.get(f"/v1/people/{b[1]}", headers=a[0])).json()
    assert card["relation"] == "none" and card["shared"] == ["Night owls"]
    assert (await client.post("/v1/circle/requests", headers=a[0], json={"to": b[1]})).json() == {
        "relation": "asked"
    }
    assert (await client.post("/v1/circle/requests", headers=a[0], json={"to": b[1]})).json() == {
        "relation": "asked"
    }
    assert (await client.get(f"/v1/people/{b[1]}", headers=a[0])).json()["relation"] == "asked"
    assert [p["id"] for p in (await client.get("/v1/circle", headers=a[0])).json()["asked"]] == [
        b[1]
    ]

    seen = (await client.get("/v1/circle", headers=b[0])).json()
    assert (
        seen["requests"][0]["via"] == "Night owls" and seen["requests"][0]["person"]["id"] == a[1]
    )
    card = (await client.get(f"/v1/people/{a[1]}", headers=b[0])).json()
    assert card["relation"] == "asking" and card["request_id"] == seen["requests"][0]["id"]
    assert (
        await client.post(f"/v1/circle/requests/{card['request_id']}/accept", headers=a[0])
    ).status_code == 404  # not yours to accept
    assert (
        await client.post(f"/v1/circle/requests/{card['request_id']}/accept", headers=b[0])
    ).status_code == 204
    assert [p["id"] for p in (await client.get("/v1/circle", headers=a[0])).json()["friends"]] == [
        b[1]
    ]
    assert (await client.get("/v1/circle", headers=b[0])).json()["requests"] == []
    assert (await client.post("/v1/circle/requests", headers=b[0], json={"to": a[1]})).json() == {
        "relation": "friends"
    }
    assert (await client.get(f"/v1/people/{a[1]}", headers=b[0])).json()["relation"] == "friends"
    assert (await client.get(f"/v1/people/{a[1]}", headers=a[0])).json()["relation"] == "me"

    assert (await client.delete(f"/v1/circle/friends/{b[1]}", headers=a[0])).status_code == 204
    assert (await client.get("/v1/circle", headers=b[0])).json()["friends"] == []


async def test_asking_back_is_a_yes_and_declining_is_silent(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    c = await person(client, 3, "night-owls")
    await client.post("/v1/circle/requests", headers=a[0], json={"to": b[1]})
    assert (await client.post("/v1/circle/requests", headers=b[0], json={"to": a[1]})).json() == {
        "relation": "friends"
    }

    await client.post("/v1/circle/requests", headers=c[0], json={"to": a[1]})
    rid = (await client.get("/v1/circle", headers=a[0])).json()["requests"][0]["id"]
    assert (await client.delete(f"/v1/circle/requests/{rid}", headers=b[0])).status_code == 404
    assert (await client.delete(f"/v1/circle/requests/{rid}", headers=a[0])).status_code == 204
    assert (await client.get("/v1/circle", headers=c[0])).json()[
        "asked"
    ] == []  # just gone, no "declined"

    await client.post("/v1/circle/requests", headers=c[0], json={"to": b[1]})
    assert (await client.delete(f"/v1/circle/asked/{b[1]}", headers=c[0])).status_code == 204
    assert (await client.get("/v1/circle", headers=b[0])).json()["requests"] == []


async def test_letters_go_to_friends_arrive_at_the_post_and_cost_a_stamp(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    r = await client.post("/v1/letters", headers=a[0], json=letter(b[1]))
    assert r.status_code == 403 and r.json()["error"]["code"] == "not_friends"
    await friends(client, a, b)

    s = (await client.get("/v1/me/stamps", headers=a[0])).json()
    assert s["left"] == 10 and s["per_week"] == 10
    sent = await client.post("/v1/letters", headers=a[0], json=letter(b[1]))
    assert sent.status_code == 201
    lid = sent.json()["id"]
    assert datetime.fromisoformat(sent.json()["deliver_at"]) > datetime.now(UTC) + timedelta(
        minutes=29
    )
    assert (await client.get("/v1/me/stamps", headers=a[0])).json()["left"] == 9

    mine = (await client.get("/v1/letters", headers=a[0])).json()
    assert (
        mine[0]["dir"] == "out"
        and mine[0]["status"] == "sealed"
        and mine[0]["person"]["id"] == b[1]
    )
    assert (await client.get("/v1/letters", headers=b[0])).json() == []  # not arrived yet
    assert (await client.get(f"/v1/letters/{lid}", headers=b[0])).status_code == 404

    await arrive_now()
    got = (await client.get("/v1/letters", headers=b[0])).json()
    assert (
        got[0]["dir"] == "in"
        and got[0]["opened"] is False
        and got[0]["body"] == "Dear you, the rain stopped."
    )
    # once it arrives it is theirs: it leaves the sender's side
    assert (await client.get("/v1/letters", headers=a[0])).json() == []
    assert (await client.get(f"/v1/letters/{lid}", headers=a[0])).status_code == 404
    assert (await client.post(f"/v1/letters/{lid}/opened", headers=a[0])).status_code == 404
    assert (await client.post(f"/v1/letters/{lid}/opened", headers=b[0])).status_code == 204
    assert (await client.get(f"/v1/letters/{lid}", headers=b[0])).json()["opened"] is True
    r = await client.post(f"/v1/letters/{lid}/return", headers=b[0])
    assert r.status_code == 409 and r.json()["error"]["code"] == "already_opened"


async def test_sending_back_unread(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    await friends(client, a, b)
    lid = (await client.post("/v1/letters", headers=a[0], json=letter(b[1]))).json()["id"]
    await arrive_now()
    assert (await client.post(f"/v1/letters/{lid}/return", headers=b[0])).status_code == 204
    assert (await client.get("/v1/letters", headers=b[0])).json() == []
    assert (await client.get(f"/v1/letters/{lid}", headers=a[0])).json()["status"] == "returned"


async def test_ten_stamps_a_week(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    await friends(client, a, b)
    for _ in range(10):
        assert (
            await client.post("/v1/letters", headers=a[0], json=letter(b[1]))
        ).status_code == 201
    r = await client.post("/v1/letters", headers=a[0], json=letter(b[1]))
    assert r.status_code == 409 and r.json()["error"]["code"] == "no_stamps"
    s = (await client.get("/v1/me/stamps", headers=a[0])).json()
    assert s["left"] == 0
    resets = datetime.fromisoformat(s["resets_at"]).astimezone(ZoneInfo("Africa/Kampala"))
    assert resets.weekday() == 0 and resets.hour == 0 and resets > datetime.now(UTC)

    async with SessionLocal() as db:  # a week goes by
        await db.execute(update(Letter).values(created_at=datetime.now(UTC) - timedelta(days=8)))
        await db.commit()
    assert (await client.get("/v1/me/stamps", headers=a[0])).json()["left"] == 10


@pytest.mark.parametrize(
    "over",
    [
        {"body": "   "},
        {"body": "x" * 1501},
        {"paper": "gold"},
        {"style": "fancy"},
        {"signature": "<script>"},
    ],
)
async def test_bad_letters(client: httpx.AsyncClient, over: dict[str, object]) -> None:
    a = await person(client, 1, "night-owls")
    assert (
        await client.post("/v1/letters", headers=a[0], json=letter(a[1], **over))
    ).status_code == 422


def test_the_post_goes_at_eight_and_five_kampala_time() -> None:
    kla = ZoneInfo("Africa/Kampala")

    def at(h: int, m: int = 0) -> datetime:
        return datetime(2026, 12, 10, h, m, tzinfo=kla)

    assert service.next_post(at(6), kla) == at(8)
    assert service.next_post(at(7, 45), kla) == at(17)  # under half an hour away: the next one
    assert service.next_post(at(18), kla) == datetime(2026, 12, 11, 8, tzinfo=kla)
    assert service.week_start(at(18), kla) == datetime(2026, 12, 7, tzinfo=kla)  # the Monday before


def test_letters_can_skip_the_wait_for_local_testing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "letters_deliver_now", True)
    now = datetime.now(UTC)
    assert service.next_post(now, ZoneInfo("Africa/Kampala")) == now


async def test_spaces_say_when_a_room_is_on_or_something_new_was_posted(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls", "animals")
    b = await person(client, 2, "night-owls", "animals")

    def flags(rows: list[dict[str, Any]]) -> dict[str, tuple[bool, bool]]:
        return {s["id"]: (s["live"], s["fresh"]) for s in rows}

    assert flags((await client.get("/v1/spaces?joined=true", headers=a[0])).json()) == {
        "night-owls": (False, False),
        "animals": (False, False),
    }
    await client.post(
        "/v1/rooms", headers=b[0], json={"space_id": "night-owls", "title": "Up late", "cap": 4}
    )
    await client.post(
        "/v1/posts", headers=b[0], json={"space_id": "animals", "kind": "words", "text": "Cat."}
    )
    assert flags((await client.get("/v1/spaces?joined=true", headers=a[0])).json()) == {
        "night-owls": (True, False),
        "animals": (False, True),
    }
    assert flags((await client.get("/v1/spaces?joined=true", headers=b[0])).json())["animals"] == (
        False,
        False,
    )  # your own post is not news


async def test_the_demo_community(client: httpx.AsyncClient) -> None:
    from app.demo import DEMO_PASSWORD, seed_demo

    me = await person(client, 1)
    handle = (await client.get("/v1/me", headers=me[0])).json()["handle"]
    async with SessionLocal() as db:
        made = await seed_demo(db, handle)
        assert made == {"people": 12, "posts": 30, "rooms": 2}
        assert (await seed_demo(db, handle))["people"] == 0  # safe to run again
        with pytest.raises(RuntimeError):
            await seed_demo(db, "nobody_here")
    c = (await client.get("/v1/circle", headers=me[0])).json()
    assert len(c["friends"]) == 3 and c["requests"][0]["person"]["name"] == "Grace"
    assert (await client.get("/v1/letters", headers=me[0])).json()[0]["person"]["name"] == "Amara"
    assert len((await client.get("/v1/feed", headers=me[0])).json()) > 5
    rooms = (await client.get("/v1/rooms", headers=me[0])).json()
    assert {r["title"] for r in rooms} >= {
        "The porch",
        "Late night, no talking required",
        "After-work unwind",
    }
    r = await client.post(
        "/v1/auth/login", json={"email": "amara_n@demo.niamind.app", "password": DEMO_PASSWORD}
    )
    assert r.status_code == 200, r.text


def test_time_zones_never_fail(monkeypatch: pytest.MonkeyPatch) -> None:
    """Windows without tzdata has no time zone names at all: fall back to Kampala's fixed +03:00."""
    from zoneinfo import ZoneInfoNotFoundError

    def missing(key: str) -> ZoneInfo:
        raise ZoneInfoNotFoundError(key)

    monkeypatch.setattr(service, "ZoneInfo", missing)
    tz = service._tz("Africa/Kampala")
    assert tz.utcoffset(None) == timedelta(hours=3)
    assert (
        service.week_start(datetime(2026, 12, 10, 18, tzinfo=UTC), tz).isoformat()
        == "2026-12-07T00:00:00+03:00"
    )
    monkeypatch.undo()
    assert str(service._tz("Not/AZone")) == "Africa/Kampala"


async def test_testing_knobs_for_letters(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    s = get_settings()
    for k in (
        "letters_deliver_now",
        "letter_delay_minutes",
        "letter_post_times",
        "stamps_per_week",
    ):
        monkeypatch.setattr(s, k, getattr(s, k))  # put everything back afterwards
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    await friends(client, a, b)
    knobs = (await client.get("/v1/dev/letters", headers=a[0])).json()
    assert knobs == {
        "mode": "post",
        "post_times": ["08:00", "17:00"],
        "delay_minutes": 5,
        "stamps_per_week": 10,
    }

    r = await client.put(
        "/v1/dev/letters",
        headers=a[0],
        json={**knobs, "mode": "minutes", "delay_minutes": 2, "stamps_per_week": 40},
    )
    assert r.json()["mode"] == "minutes" and r.json()["stamps_per_week"] == 40
    sent = (await client.post("/v1/letters", headers=a[0], json=letter(b[1]))).json()
    wait = datetime.fromisoformat(sent["deliver_at"]) - datetime.now(UTC)
    assert timedelta(minutes=1) < wait <= timedelta(minutes=2)
    assert (await client.get("/v1/me/stamps", headers=a[0])).json()["left"] == 39

    assert (await client.post("/v1/dev/letters/deliver", headers=b[0])).json() == {"delivered": 1}
    assert len((await client.get("/v1/letters", headers=b[0])).json()) == 1

    r = await client.put("/v1/dev/letters", headers=a[0], json={**knobs, "mode": "now"})
    sent = (await client.post("/v1/letters", headers=a[0], json=letter(b[1]))).json()
    assert datetime.fromisoformat(sent["deliver_at"]) <= datetime.now(UTC)
    r = await client.put(
        "/v1/dev/letters", headers=a[0], json={**knobs, "post_times": ["21:30", "07:05", "07:05"]}
    )
    assert r.json()["post_times"] == ["07:05", "21:30"] and r.json()["mode"] == "post"
    assert (
        await client.put("/v1/dev/letters", headers=a[0], json={**knobs, "post_times": ["25:00"]})
    ).status_code == 422

    monkeypatch.setattr(s, "app_env", "production")
    assert (await client.get("/v1/dev/letters", headers=a[0])).status_code == 404


async def test_a_few_words_and_a_link_show_on_your_card(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    r = await client.patch(
        "/v1/me/profile", headers=b[0], json={"bio": "Slow walks.", "link": "example.com/me"}
    )
    assert r.json()["profile"]["link"] == "https://example.com/me"
    card = (await client.get(f"/v1/people/{b[1]}", headers=a[0])).json()
    assert (card["bio"], card["link"]) == ("Slow walks.", "https://example.com/me")
    for bad in ("javascript:alert(1)", "not a link", "ftp://example.com", "x" * 201):
        r = await client.patch("/v1/me/profile", headers=b[0], json={"link": bad})
        assert r.status_code == 422, bad
    r = await client.patch("/v1/me/profile", headers=b[0], json={"link": ""})
    assert r.json()["profile"]["link"] == ""
