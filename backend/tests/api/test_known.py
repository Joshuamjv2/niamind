"""Friends in a space: only friends, and only when they let their friends see it. Never a count."""

import httpx
import pytest

from tests.api.test_circle import friends
from tests.api.test_circle import person as someone

pytestmark = pytest.mark.usefixtures("seeded")
Someone = tuple[dict[str, str], str]


async def known(client: httpx.AsyncClient, h: dict[str, str], slug: str) -> tuple[list[str], bool]:
    s = (await client.get(f"/v1/spaces/{slug}", headers=h)).json()
    return [k["person"]["id"] for k in s["known"]], s["known_more"]


async def show(client: httpx.AsyncClient, who: Someone, slug: str, on: bool = True) -> int:
    r = await client.put(f"/v1/spaces/{slug}/shown", headers=who[0], json={"on": on})
    return r.status_code


async def test_only_friends_who_let_friends_see(client: httpx.AsyncClient) -> None:
    me = await someone(client, 1, "night-owls", "slow-walks")
    friend = await someone(client, 2, "slow-walks", "animals")
    owl = await someone(client, 3, "night-owls", "animals")  # in a space with you, not a friend
    await friends(client, me, friend)

    assert await known(client, me[0], "animals") == ([], False)  # off to start with
    assert await show(client, friend, "animals") == 204
    assert await show(client, owl, "animals") == 204
    assert await known(client, me[0], "animals") == ([friend[1]], False)
    found = (await client.get("/v1/spaces", headers=me[0])).json()
    animals = next(s for s in found if s["id"] == "animals")
    assert [k["person"]["id"] for k in animals["known"]] == [friend[1]]
    # it's for that one space
    assert await known(client, me[0], "slow-walks") == ([], False)

    await show(client, friend, "animals", on=False)
    assert await known(client, me[0], "animals") == ([], False)
    assert await show(client, me, "animals") == 404  # not in it


async def test_choosing_it_while_joining(client: httpx.AsyncClient) -> None:
    me, friend = await someone(client, 1, "night-owls"), await someone(client, 2, "night-owls")
    await friends(client, me, friend)
    r = await client.post("/v1/spaces/animals/join", headers=friend[0], json={"shown": True})
    assert r.status_code == 200
    assert await known(client, me[0], "animals") == ([friend[1]], False)
    mine = {s["id"]: s["shown"] for s in (await client.get("/v1/spaces", headers=friend[0])).json()}
    assert mine["animals"] is True and mine["night-owls"] is False


async def test_never_more_than_three_and_never_someone_kept_apart(
    client: httpx.AsyncClient,
) -> None:
    me = await someone(client, 1, "night-owls")
    others = [await someone(client, n, "night-owls", "animals") for n in range(2, 7)]
    for o in others:
        await friends(client, me, o)
        await show(client, o, "animals")
    assert (await client.put(f"/v1/people/{others[0][1]}/block", headers=me[0])).status_code == 204
    who, more = await known(client, me[0], "animals")
    assert len(who) == 3 and more is True and others[0][1] not in who


async def test_the_full_list(client: httpx.AsyncClient) -> None:
    me = await someone(client, 1, "night-owls")
    others = [await someone(client, n, "night-owls", "animals") for n in range(2, 7)]
    for o in others:
        await friends(client, me, o)
    for o in others[:-1]:  # the last one keeps it to themselves
        await show(client, o, "animals")
    r = await client.get("/v1/spaces/animals/friends", headers=me[0])
    assert {p["id"] for p in r.json()} == {o[1] for o in others[:-1]}
    assert (await client.get("/v1/spaces/animals/friends", headers=others[0][0])).json() == []
    assert (await client.get("/v1/spaces/nowhere/friends", headers=me[0])).status_code == 404
    assert (await client.get("/v1/spaces/animals/friends")).status_code == 401
