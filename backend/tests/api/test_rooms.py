from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update

from app.config import get_settings
from app.db import SessionLocal
from app.modules.media.storage import LocalStorage
from app.modules.rooms import service
from app.modules.rooms.models import Room, RoomMessage
from tests.helpers import bearer, signup

pytestmark = pytest.mark.usefixtures("seeded")


async def person(client: httpx.AsyncClient, n: int, *spaces: str) -> dict[str, str]:
    h = bearer(await signup(client, n))
    for s in spaces:
        assert (await client.post(f"/v1/spaces/{s}/join", headers=h)).status_code == 200
    return h


async def open_room(client: httpx.AsyncClient, h: dict[str, str], **body: object) -> str:
    r = await client.post(
        "/v1/rooms",
        headers=h,
        json={
            "space_id": "night-owls",
            "title": "Late, quiet",
            "topic": "slow week",
            "cap": 4,
            **body,
        },
    )
    assert r.status_code == 201, r.text
    rid: str = r.json()["id"]
    return rid


async def porch_id(client: httpx.AsyncClient, h: dict[str, str]) -> str:
    rooms = (await client.get("/v1/rooms", headers=h)).json()
    assert rooms[0]["space_id"] == "open" and rooms[0]["title"] == "The porch"
    pid: str = rooms[0]["id"]
    return pid


async def test_everyone_sees_the_porch_and_only_rooms_in_their_spaces(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2)
    rid = await open_room(client, a)
    seen_by_a = (await client.get("/v1/rooms", headers=a)).json()
    assert [r["title"] for r in seen_by_a] == ["The porch", "Late, quiet"]
    assert seen_by_a[0]["hosts"][0]["name"] == "Niamind team"
    mine = seen_by_a[1]
    assert (
        mine["space_id"] == "night-owls"
        and mine["here"] == 1
        and mine["cap"] == 4
        and not mine["closing"]
    )
    assert [f["handle"] for f in mine["faces"]] == [f["handle"] for f in mine["hosts"]]
    assert [r["title"] for r in (await client.get("/v1/rooms", headers=b)).json()] == ["The porch"]
    assert (await client.get(f"/v1/rooms/{rid}", headers=b)).status_code == 404
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=b)).status_code == 404


async def test_a_room_that_is_over_is_not_listed(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")

    async def titles(h: dict[str, str]) -> list[str]:
        return [r["title"] for r in (await client.get("/v1/rooms", headers=h)).json()]

    # everyone left: nothing to join, though its link still works for a few minutes
    rid = await open_room(client, a)
    assert "Late, quiet" in await titles(b)
    await client.post("/v1/me/room/leave", headers=a)
    assert await titles(b) == ["The porch"] == await titles(a)
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=a)).status_code == 200
    assert "Late, quiet" in await titles(b)
    # its time ran out: only whoever is in it still sees it
    async with SessionLocal() as db:
        await db.execute(
            update(Room).where(Room.title == "Late, quiet").values(ends_at=datetime.now(UTC))
        )
        await db.commit()
    assert await titles(b) == ["The porch"]
    assert "Late, quiet" in await titles(a)


async def test_one_room_at_a_time_and_chat_starts_when_you_come_in(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    rid = await open_room(client, a)
    assert (await client.get("/v1/me/room", headers=a)).json() == {"id": rid}
    assert (
        await client.post("/v1/me/room/messages", headers=a, json={"text": "Before you came."})
    ).status_code == 201

    porch = await porch_id(client, b)
    assert (await client.post(f"/v1/rooms/{porch}/join", headers=b)).status_code == 200
    assert (
        await client.post(f"/v1/rooms/{rid}/join", headers=b)
    ).status_code == 200  # moves b out of the porch
    assert (await client.get("/v1/me/room", headers=b)).json() == {"id": rid}
    assert (await client.get("/v1/rooms", headers=b)).json()[0]["here"] == 0

    v = (await client.get(f"/v1/rooms/{rid}", headers=b)).json()
    assert v["joined"] and not v["speaking"] and not v["is_host"] and v["messages"] == []
    assert v["room"]["here"] == 2 and len(v["room"]["faces"]) == 1  # listeners are unseen

    r = await client.post("/v1/me/room/messages", headers=b, json={"text": "hi"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "listening"
    assert (await client.post("/v1/me/room/speak", headers=b)).status_code == 204
    assert (
        await client.post("/v1/me/room/messages", headers=b, json={"text": "  hi  "})
    ).status_code == 201
    voice = {"ref": "device:abc-1", "secs": 12}
    assert (
        await client.post("/v1/me/room/messages", headers=b, json={"voice": voice})
    ).status_code == 201
    assert (
        await client.post("/v1/me/room/messages", headers=b, json={"text": " "})
    ).status_code == 422

    v = (await client.get(f"/v1/rooms/{rid}", headers=b)).json()
    assert [m["text"] for m in v["messages"]] == ["hi", ""] and v["messages"][1]["voice"] == {
        **voice,
        "url": None,
    }
    assert v["speaking"] and len(v["room"]["faces"]) == 2
    host_view = (await client.get(f"/v1/rooms/{rid}", headers=a)).json()
    assert [m["text"] for m in host_view["messages"]] == ["Before you came.", "hi", ""]

    assert (await client.post("/v1/me/room/leave", headers=b)).status_code == 204
    assert (await client.get("/v1/me/room", headers=b)).json() == {"id": None}
    assert (await client.post("/v1/me/room/speak", headers=b)).json()["error"][
        "code"
    ] == "not_in_room"
    assert (
        await client.post("/v1/me/room/leave", headers=b)
    ).status_code == 204  # leaving twice is fine


async def test_pins_notes_and_what_only_hosts_can_do(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    rid = await open_room(client, a)
    await client.post(f"/v1/rooms/{rid}/join", headers=b)
    await client.post("/v1/me/room/speak", headers=b)
    mid = (
        await client.post(
            "/v1/me/room/messages", headers=b, json={"text": "No advice unless asked."}
        )
    ).json()["id"]

    assert (
        await client.post(f"/v1/me/room/messages/{mid}/suggest-pin", headers=b)
    ).status_code == 204
    assert (await client.get(f"/v1/rooms/{rid}", headers=b)).json()["pin_requests"] == []
    asks = (await client.get(f"/v1/rooms/{rid}", headers=a)).json()["pin_requests"]
    assert [m["id"] for m in asks] == [mid]

    for call in (
        client.put(f"/v1/me/room/messages/{mid}/pin", headers=b),
        client.delete(f"/v1/me/room/messages/{mid}/suggest-pin", headers=b),
        client.patch("/v1/me/room", headers=b, json={"cap": 10}),
        client.post("/v1/me/room/close", headers=b),
    ):
        r = await call
        assert r.status_code == 403 and r.json()["error"]["code"] == "not_host"

    assert (
        await client.delete(f"/v1/me/room/messages/{mid}/suggest-pin", headers=a)
    ).status_code == 204
    assert (await client.get(f"/v1/rooms/{rid}", headers=a)).json()["pin_requests"] == []
    assert (await client.put(f"/v1/me/room/messages/{mid}/pin", headers=a)).status_code == 204
    c = await person(client, 3, "night-owls")
    await client.post(f"/v1/rooms/{rid}/join", headers=c)
    late = (await client.get(f"/v1/rooms/{rid}", headers=c)).json()
    assert late["messages"] == [] and [p["text"] for p in late["pins"]] == [
        "No advice unless asked."
    ]  # pins catch you up
    assert (await client.delete(f"/v1/me/room/messages/{mid}/pin", headers=a)).status_code == 204
    assert (await client.get(f"/v1/rooms/{rid}", headers=c)).json()["pins"] == []
    missing = "00000000-0000-7000-8000-000000000000"
    assert (await client.put(f"/v1/me/room/messages/{missing}/pin", headers=a)).status_code == 404

    assert (
        await client.post("/v1/me/room/notes", headers=c, json={"text": "Not yet"})
    ).status_code == 409  # listening: stepping forward comes first
    await client.post("/v1/me/room/speak", headers=c)
    assert (
        await client.post(
            "/v1/me/room/notes", headers=c, json={"text": "  Breathe out longer than in.  "}
        )
    ).status_code == 204
    assert (
        await client.post("/v1/me/room/notes", headers=c, json={"text": "   "})
    ).status_code == 422
    notes = (await client.get(f"/v1/rooms/{rid}", headers=a)).json()["notes"]
    assert [n["text"] for n in notes] == ["Breathe out longer than in."]


async def test_full_rooms_the_line_and_size(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    rid = await open_room(client, a, cap=4)
    others = [await person(client, n, "night-owls") for n in range(2, 6)]
    for h in others[:3]:
        assert (await client.post(f"/v1/rooms/{rid}/join", headers=h)).status_code == 200
    last = others[3]
    r = await client.post(f"/v1/rooms/{rid}/join", headers=last)
    assert r.status_code == 409 and r.json()["error"]["code"] == "full"
    assert (await client.post(f"/v1/rooms/{rid}/line", headers=last)).json() == {"on": True}
    assert (await client.get("/v1/rooms", headers=last)).json()[1]["in_line"] is True

    assert (await client.patch("/v1/me/room", headers=a, json={"cap": 31})).status_code == 422
    assert (await client.patch("/v1/me/room", headers=a, json={"cap": 6})).json() == {"cap": 6}
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=last)).status_code == 200
    assert (await client.get("/v1/rooms", headers=last)).json()[1][
        "in_line"
    ] is False  # out of the line once in
    # never below who is in
    assert (await client.patch("/v1/me/room", headers=a, json={"cap": 4})).json() == {"cap": 5}
    assert (await client.post(f"/v1/rooms/{rid}/line", headers=last)).json() == {"on": True}
    assert (await client.post(f"/v1/rooms/{rid}/line", headers=last)).json() == {"on": False}


async def test_rooms_that_start_later(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    later = datetime.now(UTC) + timedelta(hours=3)
    rid = await open_room(client, a, title="Write-it-out hour", starts_at=later.isoformat())
    assert (await client.get("/v1/me/room", headers=a)).json() == {"id": None}  # not in it yet
    room = next(r for r in (await client.get("/v1/rooms", headers=b)).json() if r["id"] == rid)
    assert room["starts_at"] is not None and room["going"] is False
    assert (await client.get("/v1/rooms", headers=a)).json()[-1][
        "going"
    ] is True  # the host is going
    r = await client.post(f"/v1/rooms/{rid}/join", headers=b)
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_started"
    assert (await client.post(f"/v1/rooms/{rid}/going", headers=b)).json() == {"on": True}
    assert (await client.post(f"/v1/rooms/{rid}/going", headers=b)).json() == {"on": False}
    too_far = (datetime.now(UTC) + timedelta(days=8)).isoformat()
    r = await client.post(
        "/v1/rooms",
        headers=a,
        json={"space_id": "night-owls", "title": "x", "cap": 4, "starts_at": too_far},
    )
    assert r.status_code == 422 and r.json()["error"]["code"] == "too_far"

    async with SessionLocal() as db:  # time passes
        await db.execute(
            update(Room)
            .where(Room.title == "Write-it-out hour")
            .values(starts_at=datetime.now(UTC) - timedelta(minutes=1))
        )
        await db.commit()
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=b)).status_code == 200


async def test_opening_a_room_needs_a_space_you_are_in(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    for space in ("open", "work-life", "slow-mornings", "nowhere-at-all"):
        r = await client.post(
            "/v1/rooms", headers=a, json={"space_id": space, "title": "Hi", "cap": 4}
        )
        assert r.status_code in (403, 404), space
    for bad in ({"title": "   "}, {"cap": 1}, {"cap": 31}, {"title": "x" * 61}):
        body = {"space_id": "night-owls", "title": "Hi", "cap": 4, **bad}
        assert (await client.post("/v1/rooms", headers=a, json=body)).status_code == 422, bad


async def test_closing_warns_then_the_sweep_deletes_everything(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    rid = await open_room(client, a)
    await client.post(f"/v1/rooms/{rid}/join", headers=b)
    await client.post("/v1/me/room/messages", headers=a, json={"text": "Thanks, all."})
    assert (await client.post("/v1/me/room/close", headers=a)).status_code == 204
    assert (await client.get(f"/v1/rooms/{rid}", headers=b)).json()["room"]["closing"] is True
    r = await client.post("/v1/me/room/messages", headers=a, json={"text": "one more"})
    assert r.json()["error"]["code"] == "closing"
    c = await person(client, 3, "night-owls")
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=c)).status_code == 404

    async with SessionLocal() as db:
        assert (await service.sweep(db))["rooms"] == 0  # still inside the heads-up
        await db.execute(
            update(Room)
            .where(Room.porch.is_(False))
            .values(closing_at=datetime.now(UTC) - timedelta(minutes=5))
        )
        await db.commit()
        assert (await service.sweep(db))["rooms"] == 1
        assert (
            await db.scalar(select(RoomMessage.id).where(RoomMessage.text == "Thanks, all."))
        ) is None
    assert (await client.get("/v1/me/room", headers=b)).json() == {"id": None}
    assert (await client.get(f"/v1/rooms/{rid}", headers=a)).status_code == 404


async def test_empty_rooms_go_away_and_the_porch_forgets_slowly(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    rid = await open_room(client, a)
    porch = await porch_id(client, a)
    assert (
        await client.post(f"/v1/rooms/{porch}/join", headers=a)
    ).status_code == 200  # leaves rid empty
    assert (await client.post("/v1/me/room/close", headers=a)).json()["error"]["code"] == "not_host"
    await client.post("/v1/me/room/speak", headers=a)
    await client.post("/v1/me/room/messages", headers=a, json={"text": "evening"})
    await client.post("/v1/me/room/notes", headers=a, json={"text": "a note"})

    async with SessionLocal() as db:
        assert await service.sweep(db) == {
            "left": 0,
            "went_quiet": 0,
            "rooms": 0,
            "porch_messages": 0,
            "porch_notes": 0,
        }
        old = datetime.now(UTC) - timedelta(hours=7)
        await db.execute(update(Room).where(Room.porch.is_(False)).values(emptied_at=old))
        await db.execute(update(RoomMessage).values(created_at=old))
        from app.modules.rooms.models import RoomNote

        await db.execute(update(RoomNote).values(created_at=old))
        await db.commit()
        assert await service.sweep(db) == {
            "left": 0,
            "went_quiet": 0,
            "rooms": 1,
            "porch_messages": 1,
            "porch_notes": 1,
        }
        assert (
            await db.scalar(select(Room.id).where(Room.porch)) is not None
        )  # the porch never closes
    assert (await client.get(f"/v1/rooms/{rid}", headers=a)).status_code == 404


async def test_people_who_left_without_saying_so_are_taken_out_and_the_room_ends(
    client: httpx.AsyncClient,
) -> None:
    from app.modules.rooms.models import RoomMember

    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    rid = await open_room(client, a)
    await client.post(f"/v1/rooms/{rid}/join", headers=b)
    long_ago = datetime.now(UTC) - timedelta(minutes=30)
    async with SessionLocal() as db:
        await db.execute(update(RoomMember).values(seen_at=long_ago))
        await db.commit()
    # b's app is still open and checks in; a closed the tab days ago
    assert (await client.get("/v1/me/room", headers=b)).json() == {"id": rid}
    async with SessionLocal() as db:
        out = await service.sweep(db)
        assert out["left"] == 1 and out["rooms"] == 0
    assert (await client.get("/v1/me/room", headers=a)).json() == {"id": None}

    # then b goes too: the room is empty, and after the usual wait it is gone
    async with SessionLocal() as db:
        await db.execute(update(RoomMember).values(seen_at=long_ago))
        await db.commit()
        assert (await service.sweep(db))["left"] == 1
        await db.execute(update(Room).where(Room.porch.is_(False)).values(emptied_at=long_ago))
        await db.commit()
        assert (await service.sweep(db))["rooms"] == 1
    assert (await client.get(f"/v1/rooms/{rid}", headers=a)).status_code == 404


async def test_a_room_that_went_quiet_closes_even_with_people_in_it(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    rid = await open_room(client, a)
    await client.post("/v1/me/room/messages", headers=a, json={"text": "anyone?"})
    porch = await porch_id(client, a)
    two_hours = datetime.now(UTC) - timedelta(hours=2)
    async with SessionLocal() as db:
        assert (await service.sweep(db))["went_quiet"] == 0  # someone spoke just now
        await db.execute(update(Room).values(created_at=two_hours))
        await db.execute(update(RoomMessage).values(created_at=two_hours))
        await db.commit()
        assert (await service.sweep(db))["went_quiet"] == 1  # only this room; never the porch
    view = (await client.get(f"/v1/rooms/{rid}", headers=a)).json()
    assert view["room"]["closing"] is True  # people inside get the heads-up first
    assert (await client.get(f"/v1/rooms/{porch}", headers=a)).json()["room"]["closing"] is False


async def test_the_team_can_not_close_the_porch(client: httpx.AsyncClient) -> None:
    async with SessionLocal() as db:
        from app.modules.accounts.models import User
        from app.modules.rooms.models import RoomMember

        team = await db.scalar(select(User.id).where(User.handle == "niamind"))
        porch = await db.scalar(select(Room.id).where(Room.porch))
        assert team and porch
        db.add(RoomMember(user_id=team, room_id=porch, speaking=True))
        await db.commit()
        with pytest.raises(Exception, match="The porch stays open"):
            await service.close(db, team)


WEBM = b"\x1aE\xdf\xa3" + b"\x00" * 200


async def test_voice_notes_in_a_room_play_for_everyone_and_go_with_the_room(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    rid = await open_room(client, a, cap=2)  # two people is a room too
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=b)).status_code == 200

    def voice(
        h: dict[str, str], data: bytes = WEBM, ctype: str = "audio/webm;codecs=opus", secs: int = 7
    ) -> Any:
        return client.post(
            f"/v1/me/room/voice?secs={secs}", headers={**h, "content-type": ctype}, content=data
        )

    r = await voice(b)
    assert r.status_code == 409 and r.json()["error"]["code"] == "listening"
    assert (await voice(a)).status_code == 201
    note = (await client.get(f"/v1/rooms/{rid}", headers=b)).json()["messages"][-1]["voice"]
    assert note["secs"] == 7 and note["ref"].startswith("media:") and note["url"].endswith(".webm")
    files = list((storage.root / "public" / "rooms").rglob("*.webm"))
    assert len(files) == 1
    played = await client.get("/media/" + note["url"].split("/media/", 1)[1])
    assert played.status_code == 200 and played.headers["content-type"] == "audio/webm"

    for data, ctype, code in (
        (b"<html>", "audio/webm", "bad_audio"),  # says audio, is not
        (WEBM, "image/png", "bad_audio"),
        (b"", "audio/webm", "bad_audio"),
        (b"OggS" + b"\x00" * 2_000_000, "audio/ogg", "too_big"),
    ):
        r = await voice(a, data, ctype)
        assert r.json()["error"]["code"] == code, (ctype, r.text)
    assert (await voice(a, secs=61)).status_code == 422
    for data, ctype in (
        (b"OggS..", "audio/ogg"),
        (b"\x00\x00\x00\x18ftypM4A ", "audio/mp4"),
        (b"ID3....", "audio/mpeg"),
        (b"\xff\xf1..", "audio/aac"),
    ):
        assert (await voice(a, data, ctype)).status_code == 201, ctype

    await client.post("/v1/me/room/close", headers=a)
    async with SessionLocal() as db:
        await db.execute(
            update(Room)
            .where(Room.porch.is_(False))
            .values(closing_at=datetime.now(UTC) - timedelta(minutes=5))
        )
        await db.commit()
        await service.sweep(db)
    assert (
        list((storage.root / "public" / "rooms").rglob("*.*")) == []
    )  # the sound goes with the room


async def test_voice_notes_need_storage(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.modules.media import storage as storage_module

    monkeypatch.setattr(storage_module, "_storage", lambda: None)
    a = await person(client, 1, "night-owls")
    await open_room(client, a)
    r = await client.post(
        "/v1/me/room/voice?secs=3", headers={**a, "content-type": "audio/webm"}, content=WEBM
    )
    assert r.status_code == 503 and r.json()["error"]["code"] == "voice_unavailable"


def _at(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


async def test_a_room_runs_for_the_time_chosen_and_people_inside_can_add_more(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    rid = await open_room(client, a, minutes=30)
    listed = next(r for r in (await client.get("/v1/rooms", headers=a)).json() if r["id"] == rid)
    assert listed["space_name"] == "Night owls"
    ends = _at(listed["ends_at"])
    assert timedelta(minutes=29) < ends - datetime.now(UTC) <= timedelta(minutes=30)
    porch = (await client.get("/v1/rooms", headers=a)).json()[0]
    assert porch["ends_at"] is None and porch["space_name"] == "The porch"

    # too early to add time
    r = await client.post("/v1/me/room/more-time", headers=a, json={"minutes": 30})
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_yet"
    # only 15, 30 or 60 at a time; at most two hours to start with
    assert (
        await client.post("/v1/me/room/more-time", headers=a, json={"minutes": 90})
    ).status_code == 422
    bad = await client.post(
        "/v1/rooms",
        headers=b,
        json={"space_id": "night-owls", "title": "Long", "cap": 4, "minutes": 180},
    )
    assert bad.status_code == 422

    # in its last minutes, anyone inside (not just the host) can add time
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=b)).status_code == 200
    async with SessionLocal() as db:
        await db.execute(
            update(Room)
            .where(Room.id == rid)
            .values(ends_at=datetime.now(UTC) + timedelta(minutes=5))
        )
        await db.commit()
    r = await client.post("/v1/me/room/more-time", headers=b, json={"minutes": 60})
    assert r.status_code == 200
    assert (
        timedelta(minutes=64)
        < _at(r.json()["ends_at"]) - datetime.now(UTC)
        <= timedelta(minutes=65)
    )

    # never more than two hours ahead, however often
    async with SessionLocal() as db:
        await db.execute(
            update(Room)
            .where(Room.id == rid)
            .values(ends_at=datetime.now(UTC) + timedelta(minutes=8))
        )
        await db.commit()
    for _ in range(3):
        r = await client.post("/v1/me/room/more-time", headers=a, json={"minutes": 60})
        if r.status_code != 200:
            break
    assert r.status_code == 409  # once it had plenty of time again, it was not its last minutes
    async with SessionLocal() as db:
        await db.execute(
            update(Room)
            .where(Room.id == rid)
            .values(ends_at=datetime.now(UTC) + timedelta(minutes=9))
        )
        await db.commit()
        room = await db.get(Room, rid)
        assert room is not None
        # straight from the service: a big jump is cut at two hours from now
        from app.modules.rooms.service import ROOM_AHEAD

        ends, _ = await service.more_time(db, room.created_by or rid, 60)  # type: ignore[arg-type]
        assert ends <= datetime.now(UTC) + ROOM_AHEAD


async def _last_minutes(rid: str) -> None:
    async with SessionLocal() as db:
        await db.execute(
            update(Room)
            .where(Room.id == rid)
            .values(ends_at=datetime.now(UTC) + timedelta(minutes=5))
        )
        await db.commit()


async def test_a_host_can_choose_to_approve_added_time(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    # off unless the host chooses it
    plain = await open_room(client, a, minutes=30)
    listed = next(r for r in (await client.get("/v1/rooms", headers=a)).json() if r["id"] == plain)
    assert listed["host_approves_time"] is False

    rid = await open_room(client, a, minutes=30, host_approves_time=True)
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=b)).status_code == 200
    await _last_minutes(rid)
    view = (await client.get(f"/v1/rooms/{rid}", headers=b)).json()
    assert view["room"]["host_approves_time"] is True and view["time_ask"] is None
    before = _at(view["room"]["ends_at"])

    # someone who isn't a host only asks: nothing moves yet, and everyone inside sees the ask
    r = await client.post("/v1/me/room/more-time", headers=b, json={"minutes": 30})
    assert r.status_code == 200 and r.json()["asked"] is True
    assert abs(_at(r.json()["ends_at"]) - before) < timedelta(seconds=1)
    ask = (await client.get(f"/v1/rooms/{rid}", headers=a)).json()["time_ask"]
    assert ask["minutes"] == 30 and ask["by"]["name"]
    # only a host answers
    no = await client.post("/v1/me/room/more-time/yes", headers=b)
    assert no.status_code == 403 and no.json()["error"]["code"] == "not_host"
    yes = await client.post("/v1/me/room/more-time/yes", headers=a)
    assert yes.status_code == 200
    assert (
        timedelta(minutes=34)
        < _at(yes.json()["ends_at"]) - datetime.now(UTC)
        <= timedelta(minutes=35)
    )
    assert (await client.get(f"/v1/rooms/{rid}", headers=b)).json()["time_ask"] is None
    again = await client.post("/v1/me/room/more-time/yes", headers=a)
    assert again.status_code == 409 and again.json()["error"]["code"] == "no_ask"

    # a no clears the ask and leaves the time as it was
    await _last_minutes(rid)
    await client.post("/v1/me/room/more-time", headers=b, json={"minutes": 15})
    assert (await client.post("/v1/me/room/more-time/no", headers=a)).status_code == 204
    view = (await client.get(f"/v1/rooms/{rid}", headers=b)).json()
    assert view["time_ask"] is None
    assert _at(view["room"]["ends_at"]) - datetime.now(UTC) <= timedelta(minutes=5)

    # the host still adds time straight away
    r = await client.post("/v1/me/room/more-time", headers=a, json={"minutes": 15})
    assert r.status_code == 200 and r.json()["asked"] is False
    assert _at(r.json()["ends_at"]) - datetime.now(UTC) > timedelta(minutes=19)


async def test_when_its_time_is_up_a_room_closes_with_a_heads_up(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    rid = await open_room(client, a, minutes=15)
    await client.post("/v1/me/room/messages", headers=a, json={"text": "still chatting"})
    async with SessionLocal() as db:
        assert (await service.sweep(db))["went_quiet"] == 0
        await db.execute(
            update(Room)
            .where(Room.id == rid)
            .values(ends_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        await db.commit()
        await service.sweep(db)
    view = (await client.get(f"/v1/rooms/{rid}", headers=a)).json()
    assert view["room"]["closing"] is True
    r = await client.post("/v1/me/room/more-time", headers=a, json={"minutes": 15})
    assert r.status_code == 409


async def test_a_planned_room_counts_its_time_from_its_start(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    start = datetime.now(UTC) + timedelta(hours=3)
    rid = await open_room(client, a, minutes=120, starts_at=start.isoformat())
    listed = next(r for r in (await client.get("/v1/rooms", headers=a)).json() if r["id"] == rid)
    assert abs(_at(listed["ends_at"]) - (start + timedelta(hours=2))) < timedelta(seconds=2)


async def test_when_time_runs_out_everyone_gets_the_same_heads_up(
    client: httpx.AsyncClient,
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    c = await person(client, 3, "night-owls")
    rid = await open_room(client, a)
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=b)).status_code == 200
    ended = datetime.now(UTC) - timedelta(seconds=5)
    async with SessionLocal() as db:
        await db.execute(update(Room).where(Room.id == rid).values(ends_at=ended))
        await db.commit()
    # straight away, without waiting for the cleanup: it's closing, with a countdown everyone shares
    seen = (await client.get(f"/v1/rooms/{rid}", headers=b)).json()["room"]
    assert seen["closing"] is True
    grace = timedelta(seconds=get_settings().room_close_grace_seconds)
    assert abs(_at(seen["closes_at"]) - (ended + grace)) < timedelta(seconds=1)
    # nobody new comes in, and the chat is quiet
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=c)).status_code == 404
    r = await client.post("/v1/me/room/messages", headers=b, json={"text": "one more thing"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "closing"
    # when the cleanup runs, the countdown doesn't restart
    async with SessionLocal() as db:
        await service.sweep(db)
    again = (await client.get(f"/v1/rooms/{rid}", headers=b)).json()["room"]
    assert again["closes_at"] == seen["closes_at"]


async def test_a_host_changes_what_the_room_is_about(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    guest = await person(client, 2, "night-owls")
    long = "Shoes off, day done.\n\n\n\nCome and   talk. " + "x" * 400
    rid = await open_room(client, host, topic=long)
    await client.post(f"/v1/rooms/{rid}/join", headers=guest)

    async def seen() -> dict[str, Any]:
        rooms = (await client.get("/v1/rooms", headers=guest)).json()
        return next(r for r in rooms if r["id"] == rid)

    first = await seen()
    assert first["topic"].startswith("Shoes off, day done.\n\nCome and talk. x")
    assert first["opened_at"] and first["starts_at"] is None
    new = {"title": " Late,  loud ", "topic": "Music now"}
    r = await client.put("/v1/me/room/about", headers=guest, json=new)
    assert r.status_code == 403
    assert (await client.put("/v1/me/room/about", headers=host, json=new)).status_code == 204
    assert ((await seen())["title"], (await seen())["topic"]) == ("Late, loud", "Music now")
    for bad in ({"title": "  "}, {"title": "ok", "topic": "x" * 501}):
        r = await client.put("/v1/me/room/about", headers=host, json=bad)
        assert r.status_code == 422


async def test_the_room_itself_shows_everyone_talking(client: httpx.AsyncClient) -> None:
    host = await person(client, 1, "night-owls")
    rid = await open_room(client, host, cap=12)
    for n in range(2, 10):  # eight more talking
        h = await person(client, n, "night-owls")
        await client.post(f"/v1/rooms/{rid}/join", headers=h)
        await client.post("/v1/me/room/speak", headers=h)
    room = (await client.get(f"/v1/rooms/{rid}", headers=host)).json()["room"]
    assert (room["here"], len(room["faces"])) == (9, 9)
    listed = (await client.get("/v1/rooms", headers=host)).json()
    assert len(next(r for r in listed if r["id"] == rid)["faces"]) == 6
