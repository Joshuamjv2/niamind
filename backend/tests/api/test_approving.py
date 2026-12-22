"""New spaces wait for the team, unless the team turned that off."""

import httpx
import pytest

from app.mailer import ConsoleMailer
from tests.api.test_safety import staff
from tests.helpers import bearer, signup

pytestmark = pytest.mark.usefixtures("seeded")
NEW = {
    "title": "Bakers",
    "about": "Bread, cakes and slow Sunday mornings in the kitchen.",
    "colour": "#FBD8C4",
}
Headers = dict[str, str]


async def told(client: httpx.AsyncClient, h: Headers) -> list[tuple[str, str]]:
    items = (await client.get("/v1/updates", headers=h)).json()["items"]
    return [(u["kind"], u["data"].get("reason") or u["data"]["space"]) for u in items]


async def test_only_its_starter_and_the_team_see_it(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    team = await staff(client, 9)
    me, other = bearer(await signup(client, 1)), bearer(await signup(client, 2))
    mailer.outbox.clear()
    r = await client.post("/v1/spaces", headers=me, json=NEW)
    assert r.json() == {"id": "bakers", "status": "waiting"}
    assert [m.subject.split(" wants")[1] for m in mailer.outbox] == [" to start Bakers"]
    assert await told(client, team) == [("space_asked", "bakers")]

    (mine,) = (await client.get("/v1/spaces/discover?q=bakers", headers=me)).json()
    assert (mine["status"], mine["mine"], mine["can_delete"]) == ("waiting", True, True)
    for h in (other, team):  # the team has it on the Team page, not among everyone's spaces
        for url in ("discover?q=bakers", "search?q=bakers", "for-you", ""):
            got = (await client.get(f"/v1/spaces/{url}".rstrip("/"), headers=h)).json()
            assert "bakers" not in [s["id"] for s in got]
    assert (await client.get("/v1/spaces/bakers", headers=other)).status_code == 404
    assert (await client.post("/v1/spaces/bakers/join", headers=other)).status_code == 404
    assert (await client.get("/p/spaces/bakers")).status_code == 404
    assert "bakers" not in (await client.get("/p/sitemap-spaces.xml")).text
    all_of_them = (await client.get("/v1/admin/spaces", headers=team)).json()
    (waiting,) = [s for s in all_of_them if s["status"] == "waiting"]
    assert waiting["started_by"]["handle"].endswith("1") and waiting["asked_at"]
    assert (await client.post("/v1/spaces/bakers/leave", headers=me)).status_code == 409


async def test_approved_it_opens_and_its_starter_hears(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    team = await staff(client, 9)
    me, other = bearer(await signup(client, 1)), bearer(await signup(client, 2))
    await client.post("/v1/spaces", headers=me, json=NEW)
    yes = "/v1/admin/spaces/bakers/approve"
    assert (await client.post(yes, headers=other)).status_code == 404
    # a clearer name before it opens: its address follows
    await client.patch("/v1/spaces/bakers", headers=team, json={"title": "Sunday bakers"})
    mailer.outbox.clear()
    assert (await client.post(yes, headers=team)).status_code == 204
    assert await told(client, me) == [("space_opened", "sunday-bakers")]
    assert await told(client, team) == []  # answered: it leaves the bell
    assert [m.subject for m in mailer.outbox] == ["Sunday bakers is open"]
    assert (await client.post("/v1/spaces/sunday-bakers/join", headers=other)).status_code == 200
    again = await client.post("/v1/admin/spaces/sunday-bakers/approve", headers=team)
    assert again.json()["error"]["code"] == "already_open"
    log = (await client.get("/v1/admin/log", headers=team)).json()
    assert "approved the space Sunday bakers" in str(log)


async def test_a_no_says_why_and_it_can_come_back(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    team = await staff(client, 9)
    me, other = bearer(await signup(client, 1)), bearer(await signup(client, 2))
    await client.post("/v1/spaces", headers=me, json=NEW)
    again = "/v1/spaces/bakers/send-again"
    assert (await client.post(again, headers=me)).json()["error"]["code"] == "already_sent"
    no = {"reason": "same", "words": " Have a look at Learning to cook. "}
    r = await client.post("/v1/admin/spaces/bakers/say-no", headers=team, json=no)
    assert r.status_code == 204, r.text
    assert "one like it. Have a look at Learning to cook." in mailer.outbox[-1].body
    assert await told(client, me) == [("space_declined", "same")]
    (mine,) = (await client.get("/v1/spaces/discover?q=bakers", headers=me)).json()
    assert mine["status"] == "declined"
    assert mine["no"] == {"reason": "same", "words": "Have a look at Learning to cook."}

    assert (await client.post(again, headers=other)).status_code == 403
    assert (await client.post(again, headers=me)).status_code == 204
    (mine,) = (await client.get("/v1/spaces/discover?q=bakers", headers=me)).json()
    assert (mine["status"], mine["no"]) == ("waiting", None)
    assert await told(client, team) == [("space_asked", "bakers")]
    # changed their mind: nobody on the team is left with a line about nothing
    assert (await client.delete("/v1/spaces/bakers", headers=me)).status_code == 204
    assert await told(client, team) == []


async def test_the_team_can_turn_it_off(client: httpx.AsyncClient) -> None:
    team = await staff(client, 9)
    me = bearer(await signup(client, 1))
    url = "/v1/admin/approving"
    assert (await client.get(url, headers=me)).status_code == 404
    assert (await client.get(url, headers=team)).json() == {"on": True}
    await client.put(url, headers=team, json={"on": False})
    assert (await client.get(url, headers=team)).json() == {"on": False}
    r = await client.post("/v1/spaces", headers=me, json=NEW)
    assert r.json() == {"id": "bakers", "status": "open"}
    assert await told(client, team) == []
    await client.put(url, headers=team, json={"on": True})
    r = await client.post("/v1/spaces", headers=me, json={**NEW, "title": "More bakers"})
    assert r.json()["status"] == "waiting"
