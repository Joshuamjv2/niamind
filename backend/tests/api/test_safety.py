"""Blocking people and reporting things."""

import uuid

import httpx
import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.mailer import ConsoleMailer
from app.modules.spaces.models import Space, SpaceKeeper
from tests.api.test_circle import arrive_now, friends, letter
from tests.api.test_circle import person as someone
from tests.api.test_rooms import open_room
from tests.api.test_team import make_staff
from tests.helpers import PASSWORD, bearer, signup

pytestmark = pytest.mark.usefixtures("seeded")


async def post(client: httpx.AsyncClient, h: dict[str, str], text: str = "Long night.") -> str:
    r = await client.post(
        "/v1/posts", headers=h, json={"space_id": "night-owls", "kind": "words", "text": text}
    )
    assert r.status_code == 201, r.text
    pid: str = r.json()["id"]
    return pid


async def feed_ids(client: httpx.AsyncClient, h: dict[str, str]) -> list[str]:
    return [p["id"] for p in (await client.get("/v1/feed", headers=h)).json()]


async def report(
    client: httpx.AsyncClient, h: dict[str, str], kind: str, id: str, reason: str = "unkind"
) -> httpx.Response:
    return await client.post(
        "/v1/reports", headers=h, json={"kind": kind, "id": id, "reason": reason}
    )


async def staff(client: httpx.AsyncClient, n: int) -> dict[str, str]:
    data = await signup(client, n)
    await make_staff(data)
    return bearer(data)


async def test_a_block_keeps_two_people_apart_both_ways(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    await friends(client, a, b)
    pa, pb = await post(client, a[0], "from a"), await post(client, b[0], "from b")
    await client.post(f"/v1/posts/{pa}/comments", headers=b[0], json={"text": "b says hi"})

    assert (await client.put(f"/v1/people/{b[1]}/block", headers=a[0])).status_code == 204

    assert pb not in await feed_ids(client, a[0])
    assert pa not in await feed_ids(client, b[0])
    assert (await client.get(f"/v1/posts/{pa}", headers=b[0])).status_code == 404
    thread = (await client.get(f"/v1/posts/{pa}/comments", headers=a[0])).json()["comments"]
    assert thread == []
    assert (await client.get(f"/v1/people/{b[1]}", headers=a[0])).status_code == 404
    assert (await client.get(f"/v1/people/{a[1]}", headers=b[0])).status_code == 404
    found = (await client.get("/v1/people?q=quiet", headers=b[0])).json()
    assert a[1] not in [p["id"] for p in found]
    # the friendship ended and can't be asked again
    assert (await client.get("/v1/circle", headers=a[0])).json()["friends"] == []
    r = await client.post("/v1/circle/requests", headers=b[0], json={"to": a[1]})
    assert r.status_code == 404
    # only the blocker sees the block
    assert [p["id"] for p in (await client.get("/v1/me/blocked", headers=a[0])).json()] == [b[1]]
    assert (await client.get("/v1/me/blocked", headers=b[0])).json() == []

    assert (await client.delete(f"/v1/people/{b[1]}/block", headers=a[0])).status_code == 204
    assert pb in await feed_ids(client, a[0])
    assert (await client.get("/v1/circle", headers=a[0])).json()["friends"] == []  # not back


async def test_a_block_cancels_letters_on_their_way(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    await friends(client, a, b)
    assert (await client.post("/v1/letters", headers=a[0], json=letter(b[1]))).status_code == 201
    await client.put(f"/v1/people/{a[1]}/block", headers=b[0])
    await arrive_now()
    assert (await client.get("/v1/letters", headers=b[0])).json() == []
    assert (await client.get("/v1/letters", headers=a[0])).json() == []


async def test_rooms_hosted_by_someone_kept_apart_disappear(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    rid = await open_room(client, a[0])
    rooms = [r["id"] for r in (await client.get("/v1/rooms", headers=b[0])).json()]
    assert rid in rooms
    await client.put(f"/v1/people/{a[1]}/block", headers=b[0])
    rooms = [r["id"] for r in (await client.get("/v1/rooms", headers=b[0])).json()]
    assert rid not in rooms
    assert (await client.post(f"/v1/rooms/{rid}/join", headers=b[0])).status_code == 404


async def test_reporting_hides_it_only_for_you_until_someone_acts(
    client: httpx.AsyncClient,
) -> None:
    a = await someone(client, 1, "night-owls")
    others = [await someone(client, n, "night-owls") for n in (2, 3, 4, 5)]
    pid = await post(client, a[0], "You're all overreacting.")

    assert (await report(client, a[0], "post", pid)).status_code == 422  # not your own
    assert (await report(client, others[0][0], "post", pid)).status_code == 204
    assert pid not in await feed_ids(client, others[0][0])  # hidden for the reporter at once
    # and it's gone for them, so they can't report it again
    assert (await report(client, others[0][0], "post", pid)).status_code == 404
    await report(client, others[1][0], "post", pid)
    await client.post(
        "/v1/reports",
        headers=others[2][0],
        json={"kind": "post", "id": pid, "reason": "sexual", "note": "Not okay here."},
    )
    assert pid in await feed_ids(client, others[3][0])  # nothing comes down by itself
    assert pid in await feed_ids(client, a[0])

    team = await staff(client, 9)
    groups = (await client.get("/v1/admin/reports", headers=team)).json()
    assert len(groups) == 1
    g = groups[0]
    assert (g["kind"], g["count"], g["held"]) == ("post", 3, False)
    assert g["reasons"] == ["Unkind or bullying", "Sexual or unwanted"]
    assert g["excerpt"] == "You're all overreacting." and g["place"] == "Night owls"
    assert g["notes"] == ["Not okay here."]
    assert g["person"]["id"] == a[1]
    # the team sees who reported, so it can reach out
    assert {p["id"] for p in g["reporters"]} == {o[1] for o in others[:3]}

    assert (
        await client.post(f"/v1/admin/reports/post/{pid}/keep", headers=team)
    ).status_code == 204
    assert (await client.get("/v1/admin/reports", headers=team)).json() == []


async def test_keepers_see_their_spaces_reports_but_not_who_sent_them(
    client: httpx.AsyncClient,
) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    k = await someone(client, 3, "night-owls")
    async with SessionLocal() as db:
        space = await db.scalar(select(Space).where(Space.slug == "night-owls"))
        assert space is not None
        db.add(SpaceKeeper(space_id=space.id, user_id=uuid.UUID(k[1])))
        await db.commit()
    unkind = await post(client, a[0], "Get over it.")
    worried = await post(client, a[0], "I can't do this anymore.")
    await report(client, b[0], "post", unkind)
    await report(client, b[0], "post", worried, "danger")

    seen = (await client.get("/v1/spaces/night-owls/reports", headers=k[0])).json()
    assert [g["id"] for g in seen] == [unkind]  # danger reports go to the team only
    assert seen[0]["reporters"] is None  # never who reported
    # only its keepers
    assert (await client.get("/v1/spaces/night-owls/reports", headers=b[0])).status_code == 404
    r = await client.post(f"/v1/spaces/night-owls/reports/post/{worried}/remove", headers=k[0])
    assert r.status_code == 404

    r = await client.post(f"/v1/spaces/night-owls/reports/post/{unkind}/remove", headers=k[0])
    assert r.status_code == 204
    assert unkind not in await feed_ids(client, k[0])
    assert (await client.get("/v1/spaces/night-owls/reports", headers=k[0])).json() == []


async def test_the_team_removes_and_suspends(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    pid = await post(client, a[0])
    cid = (
        await client.post(f"/v1/posts/{pid}/comments", headers=a[0], json={"text": "go away"})
    ).json()["id"]
    await report(client, b[0], "comment", cid)
    await report(client, b[0], "person", a[1])
    team = await staff(client, 9)

    assert (
        await client.post(f"/v1/admin/reports/comment/{cid}/remove", headers=team)
    ).status_code == 204
    thread = (await client.get(f"/v1/posts/{pid}/comments", headers=a[0])).json()["comments"]
    assert thread == []

    r = await client.post(f"/v1/admin/reports/person/{a[1]}/suspend", headers=team)
    assert r.status_code == 204
    assert (await client.get("/v1/me", headers=a[0])).status_code == 401  # signed out everywhere


async def test_someone_in_danger_emails_the_team_and_reach_out_is_gentle(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    team = await staff(client, 9)
    pid = await post(client, a[0], "I don't see the point anymore.")
    await report(client, b[0], "post", pid, "danger")
    danger = [m for m in mailer.outbox if "danger" in m.subject]
    assert len(danger) == 1
    assert "point" not in danger[0].body  # what was said stays in the app

    groups = (await client.get("/v1/admin/reports", headers=team)).json()
    assert groups[0]["danger"] is True
    r = await client.post(f"/v1/admin/reports/post/{pid}/reach-out", headers=team)
    assert r.status_code == 204
    note = mailer.outbox[-1]
    assert note.subject == "Checking in from Niamind" and "999" in note.body


async def test_only_the_team_sees_reports(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    assert (await client.get("/v1/admin/reports", headers=a[0])).status_code == 404


async def test_you_can_only_report_what_you_can_see(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    c = await someone(client, 3, "animals")
    pid = await post(client, a[0])
    assert (await report(client, c[0], "post", pid)).status_code == 404


async def test_the_team_can_delete_an_account(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    await friends(client, a, b)
    pid = await post(client, a[0], "something unkind")
    await client.post(f"/v1/posts/{pid}/comments", headers=b[0], json={"text": "hmm"})
    assert (await report(client, b[0], "post", pid)).status_code == 204
    team = await staff(client, 9)

    # nobody else can look or delete
    assert (await client.get("/v1/admin/people?q=quiet", headers=b[0])).status_code == 404
    assert (await client.delete("/v1/admin/people/quiet_fox1", headers=b[0])).status_code == 404

    (found,) = (await client.get("/v1/admin/people?q=@Quiet_Fox1", headers=team)).json()
    assert found["person"]["id"] == a[1]
    assert (found["posts"], found["spaces"], found["reports"], found["upheld"]) == (1, 1, 1, 0)
    assert found["on_team"] is False and found["suspended"] is False
    assert (await client.get("/v1/admin/people?q=nobody", headers=team)).json() == []
    assert len((await client.get("/v1/admin/people?q=quiet", headers=team)).json()) == 3
    # the team can't be deleted from here, yourself included
    assert (await client.delete("/v1/admin/people/quiet_fox9", headers=team)).status_code == 422

    assert (await client.delete("/v1/admin/people/quiet_fox1", headers=team)).status_code == 204
    assert (await client.get("/v1/me", headers=a[0])).status_code == 401  # signed out everywhere
    assert pid not in await feed_ids(client, b[0])
    assert (await client.get("/v1/circle", headers=b[0])).json()["friends"] == []
    assert (await client.get("/v1/admin/reports", headers=team)).json() == []
    assert (await client.get("/v1/admin/people?q=quiet_fox1", headers=team)).json() == []
    # the handle is free again
    await signup(client, 1, email="again@example.com")


async def make_keeper(k: tuple[dict[str, str], str], slug: str = "night-owls") -> None:
    async with SessionLocal() as db:
        space = await db.scalar(select(Space).where(Space.slug == slug))
        assert space is not None
        db.add(SpaceKeeper(space_id=space.id, user_id=uuid.UUID(k[1])))
        await db.commit()


async def test_a_keeper_removes_someone_and_they_can_ask_the_team(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    k = await someone(client, 3, "night-owls")
    await make_keeper(k)
    pid = await post(client, a[0], "Not nice.")
    out = f"/v1/spaces/night-owls/members/{a[1]}/remove"

    assert (await client.post(out, headers=b[0], json={})).status_code == 404  # not theirs to do
    assert (
        await client.post(f"/v1/spaces/night-owls/members/{k[1]}/remove", headers=k[0], json={})
    ).status_code == 422  # nor themselves
    r = await client.post(out, headers=k[0], json={"note": "Unkind to newcomers, three times."})
    assert r.status_code == 204
    told = mailer.outbox[-1]
    assert told.subject == "You were removed from Night owls" and "quiet_fox3" not in told.body
    assert pid not in await feed_ids(client, b[0])  # out of sight, like leaving
    again = await client.post("/v1/spaces/night-owls/join", headers=a[0])
    assert again.status_code == 403 and again.json()["error"]["code"] == "removed"
    assert (await client.get("/v1/spaces/night-owls", headers=a[0])).json()["removed"] == "removed"
    assert (await client.get("/v1/spaces/night-owls", headers=b[0])).json()["removed"] is None

    ask = "/v1/spaces/night-owls/appeal"
    assert (await client.post(ask, headers=b[0], json={})).status_code == 404
    assert (await client.get("/v1/spaces/night-owls", headers=k[0])).json()["asking"] == []
    assert (await client.post(ask, headers=a[0], json={"note": "I was joking."})).status_code == 204
    assert (await client.post(ask, headers=a[0], json={})).status_code == 409  # once
    assert (await client.get("/v1/spaces/night-owls", headers=a[0])).json()["removed"] == "asked"
    # the keepers hear, and see it on the space
    assert "asked_back" in [
        u["kind"] for u in (await client.get("/v1/updates", headers=k[0])).json()["items"]
    ]
    [w] = (await client.get("/v1/spaces/night-owls", headers=k[0])).json()["asking"]
    assert w["person"]["id"] == a[1]
    assert (w["words"], w["reason"]) == ("I was joking.", "Unkind to newcomers, three times.")
    assert (await client.get("/v1/spaces/night-owls", headers=b[0])).json()["asking"] == []

    yes = f"/v1/spaces/night-owls/asking/{a[1]}/yes"
    assert (await client.post(yes, headers=b[0])).status_code == 404  # keepers only
    team = await staff(client, 9)
    assert (await client.post(yes, headers=team)).status_code == 404  # not the team either
    assert (await client.post(yes, headers=k[0])).status_code == 204
    assert (await client.get("/v1/spaces/night-owls", headers=k[0])).json()["asking"] == []
    assert (await client.post("/v1/spaces/night-owls/join", headers=a[0])).status_code == 200


async def test_after_a_no_the_space_is_gone_for_them(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    k = await someone(client, 3, "night-owls")
    await make_keeper(k)
    await client.post(f"/v1/spaces/night-owls/members/{a[1]}/remove", headers=k[0], json={})
    await client.post("/v1/spaces/night-owls/appeal", headers=a[0], json={})
    no = f"/v1/spaces/night-owls/asking/{a[1]}/no"
    assert (await client.post(no, headers=k[0])).status_code == 204
    assert (await client.post(no, headers=k[0])).status_code == 404  # answered
    assert (await client.get("/v1/spaces/night-owls", headers=a[0])).status_code == 404
    assert (await client.post("/v1/spaces/night-owls/join", headers=a[0])).status_code == 404
    assert (
        await client.post("/v1/spaces/night-owls/appeal", headers=a[0], json={})
    ).status_code == 404
    seen = [s["id"] for s in (await client.get("/v1/spaces/discover", headers=a[0])).json()]
    seen += [s["id"] for s in (await client.get("/v1/spaces/search?q=night", headers=a[0])).json()]
    seen += [s["id"] for s in (await client.get("/v1/spaces/for-you", headers=a[0])).json()]
    assert "night-owls" not in seen
    # nobody else notices anything
    assert (await client.get("/v1/spaces/night-owls", headers=k[0])).json()["asking"] == []


async def test_reports_from_keepers_come_first_for_the_team(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    c = await someone(client, 4, "night-owls")
    k = await someone(client, 3, "night-owls")
    await make_keeper(k)
    first = await post(client, a[0], "One.")
    second = await post(client, a[0], "Two.")
    await report(client, b[0], "post", first)
    await report(client, c[0], "post", first)
    await report(client, k[0], "person", a[1])
    await report(client, k[0], "post", second)
    team = await staff(client, 9)
    groups = (await client.get("/v1/admin/reports", headers=team)).json()
    assert [(g["kind"], g["from_keeper"]) for g in groups] == [
        ("person", True),
        ("post", True),
        ("post", False),
    ]
    assert groups[2]["id"] == first
    # the flag is for the team: a keeper's own list doesn't carry it
    mine = (await client.get("/v1/spaces/night-owls/reports", headers=k[0])).json()
    assert mine and not any(g["from_keeper"] for g in mine)


async def test_the_team_can_put_back_what_it_took_down(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    pid = await post(client, a[0], "Not so bad after all.")
    cid = (
        await client.post(f"/v1/posts/{pid}/comments", headers=b[0], json={"text": "hmm"})
    ).json()["id"]
    reply = (
        await client.post(
            f"/v1/posts/{pid}/comments", headers=a[0], json={"text": "ok", "parent": cid}
        )
    ).json()["id"]
    await report(client, b[0], "post", pid)
    await report(client, a[0], "comment", cid)
    team = await staff(client, 9)
    await client.post(f"/v1/admin/reports/post/{pid}/remove", headers=team)
    await client.post(f"/v1/admin/reports/comment/{cid}/remove", headers=team)

    # gone for everyone, its author too
    assert pid not in await feed_ids(client, a[0])
    assert (await client.get(f"/v1/posts/{pid}", headers=a[0])).status_code == 404
    done = (await client.get("/v1/admin/reports/handled", headers=team)).json()
    assert [(g["kind"], g["status"], g["undo"]) for g in done] == [
        ("comment", "removed", "put_back"),
        ("post", "removed", "put_back"),
    ]
    assert (
        await client.post(f"/v1/admin/reports/post/{pid}/put-back", headers=b[0])
    ).status_code == 404

    assert (
        await client.post(f"/v1/admin/reports/post/{pid}/put-back", headers=team)
    ).status_code == 204
    assert (
        await client.post(f"/v1/admin/reports/comment/{cid}/put-back", headers=team)
    ).status_code == 204
    assert pid in await feed_ids(client, a[0])  # back for its author, as it was
    c3 = await someone(client, 4, "night-owls")  # someone who didn't report anything
    thread = (await client.get(f"/v1/posts/{pid}/comments", headers=c3[0])).json()["comments"]
    seen = {c["id"] for c in thread} | {r["id"] for c in thread for r in c.get("replies", [])}
    assert {cid, reply} <= seen
    done = (await client.get("/v1/admin/reports/handled", headers=team)).json()
    assert {(g["status"], g["undo"]) for g in done} == {("kept", None)}
    assert (
        await client.post(f"/v1/admin/reports/post/{pid}/put-back", headers=team)
    ).status_code == 404  # nothing left to undo


async def test_what_was_taken_down_is_deleted_after_30_days(client: httpx.AsyncClient) -> None:
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import update

    from app.modules.posts.models import Post
    from app.modules.safety.service import sweep_removed

    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    pid = await post(client, a[0])
    await report(client, b[0], "post", pid)
    team = await staff(client, 9)
    await client.post(f"/v1/admin/reports/post/{pid}/remove", headers=team)
    async with SessionLocal() as db:
        assert await sweep_removed(db) == 0  # not yet
        await db.execute(
            update(Post)
            .where(Post.id == uuid.UUID(pid))
            .values(removed_at=datetime.now(UTC) - timedelta(days=31))
        )
        await db.commit()
        assert await sweep_removed(db) == 1
        assert await db.get(Post, uuid.UUID(pid)) is None
    done = (await client.get("/v1/admin/reports/handled", headers=team)).json()
    assert done[0]["undo"] is None


async def test_the_team_can_lift_a_suspension(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    b = await someone(client, 2, "night-owls")
    pid = await post(client, a[0])
    await report(client, b[0], "person", a[1])
    team = await staff(client, 9)
    await client.post(f"/v1/admin/reports/person/{a[1]}/suspend", headers=team)
    login = {"email": "person1@example.com", "password": "correct horse battery"}
    assert (await client.post("/v1/auth/login", json=login)).status_code != 200
    [g] = (await client.get("/v1/admin/reports/handled", headers=team)).json()
    assert (g["status"], g["undo"]) == ("suspended", "lift")

    assert (
        await client.post(f"/v1/admin/reports/person/{a[1]}/lift", headers=team)
    ).status_code == 204
    back = await client.post("/v1/auth/login", json=login)
    assert back.status_code == 200
    again = {"Authorization": f"Bearer {back.json()['access_token']}"}
    assert pid in await feed_ids(client, again)  # everything where they left it
    assert (
        await client.post(f"/v1/admin/reports/person/{a[1]}/lift", headers=team)
    ).status_code == 404


async def test_the_team_can_suspend_someone_it_looked_up(client: httpx.AsyncClient) -> None:
    a = await someone(client, 1, "night-owls")
    team = await staff(client, 9)
    url = "/v1/admin/people/quiet_fox1"
    assert (await client.post(f"{url}/suspend", headers=a[0])).status_code == 404
    assert (await client.post(f"{url}/suspend", headers=team)).status_code == 204
    assert (await client.get("/v1/me", headers=a[0])).status_code in (401, 403)
    (found,) = (await client.get("/v1/admin/people?q=quiet_fox1", headers=team)).json()
    assert found["suspended"] is True
    assert (await client.post(f"{url}/lift", headers=team)).status_code == 204
    r = await client.post(
        "/v1/auth/login", json={"email": "person1@example.com", "password": PASSWORD}
    )
    assert r.status_code == 200, r.text
    nine = "/v1/admin/people/quiet_fox9/suspend"
    assert (await client.post(nine, headers=team)).status_code == 422
