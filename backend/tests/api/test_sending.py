"""Sending a post to a friend inside Niamind."""

import httpx
import pytest

from tests.api.test_circle import friends
from tests.api.test_circle import person as someone
from tests.api.test_posts import post
from tests.api.test_updates import kinds

pytestmark = pytest.mark.usefixtures("seeded")
Who = tuple[dict[str, str], str]


async def three(client: httpx.AsyncClient) -> tuple[Who, Who, Who, str]:
    """A writer, their reader, and the reader's friend who isn't in the writer's space."""
    writer = await someone(client, 1, "night-owls")
    sam = await someone(client, 2, "night-owls", "animals")
    ruth = await someone(client, 3, "animals")
    await friends(client, sam, ruth)
    return writer, sam, ruth, await post(client, writer[0], text="The quiet is a kindness.")


async def send(client: httpx.AsyncClient, frm: Who, to: Who, pid: str) -> int:
    body = {"to": [to[1]], "line": "thought"}
    return (await client.post(f"/v1/posts/{pid}/send", headers=frm[0], json=body)).status_code


async def waiting(client: httpx.AsyncClient, who: Who) -> list[dict[str, str]]:
    return list((await client.get("/v1/me/sent", headers=who[0])).json())


async def test_a_friend_outside_the_space_reads_it_without_the_writers_name(
    client: httpx.AsyncClient,
) -> None:
    writer, sam, ruth, pid = await three(client)
    assert await send(client, sam, ruth, pid) == 204
    assert await send(client, sam, ruth, pid) == 204  # again: nothing new
    (row,) = await waiting(client, ruth)
    assert row["line"] == "thought"
    assert (await kinds(client, ruth[0])).count("post_sent") == 1
    sent = (await client.get(f"/v1/posts/{pid}/sent", headers=sam[0])).json()
    assert sent == {"people": [ruth[1]]}

    r = await client.get(f"/v1/me/sent/{row['id']}", headers=ruth[0])
    got = r.json()
    assert got["inside"] is False
    assert got["post"]["text"] == "The quiet is a kindness."
    assert got["post"]["author"]["name"] == "Someone in Night owls"
    assert got["post"]["can_share"] is False
    assert writer[1] not in r.text and "quiet_fox1" not in r.text
    # reading it here opens nothing else
    assert (await client.get(f"/v1/posts/{pid}", headers=ruth[0])).status_code == 404
    assert (await client.get(f"/v1/me/sent/{row['id']}", headers=writer[0])).status_code == 404

    await client.post(f"/v1/me/sent/{row['id']}/opened", headers=ruth[0])
    assert await waiting(client, ruth) == []
    # still there from the bell
    assert (await client.get(f"/v1/me/sent/{row['id']}", headers=ruth[0])).status_code == 200


async def test_inside_the_space_and_your_own_post_show_the_name(client: httpx.AsyncClient) -> None:
    writer, sam, ruth, pid = await three(client)
    await friends(client, writer, sam)
    assert await send(client, writer, sam, pid) == 204
    (row,) = await waiting(client, sam)
    got = (await client.get(f"/v1/me/sent/{row['id']}", headers=sam[0])).json()
    assert got["inside"] is True and got["post"]["author"]["id"] == writer[1]

    own = await post(client, sam[0], text="Mine")
    assert await send(client, sam, ruth, own) == 204
    (row,) = await waiting(client, ruth)
    got = (await client.get(f"/v1/me/sent/{row['id']}", headers=ruth[0])).json()
    assert got["inside"] is False and got["post"]["author"]["id"] == sam[1]
    # sending someone their own post does nothing
    assert await send(client, sam, writer, pid) == 204
    assert await waiting(client, writer) == []


async def test_only_friends_and_only_what_may_be_shared(client: httpx.AsyncClient) -> None:
    writer, sam, ruth, pid = await three(client)
    stranger = await someone(client, 4, "night-owls")
    assert await send(client, sam, stranger, pid) == 403
    assert await send(client, ruth, sam, pid) == 404  # she can't see it, so she can't send it
    body = {"to": [ruth[1]], "line": "my own words"}
    r = await client.post(f"/v1/posts/{pid}/send", headers=sam[0], json=body)
    assert r.status_code == 422

    assert await send(client, sam, ruth, pid) == 204
    url = f"/v1/me/posts/{pid}"
    for off, on in (
        ({"share_open": False}, {"share_open": True}),
        ({"private": True}, {"private": False}),
    ):
        await client.patch(url, headers=writer[0], json=off)
        assert await waiting(client, ruth) == []
        await client.patch(url, headers=writer[0], json=on)
        assert len(await waiting(client, ruth)) == 1
    await client.patch(url, headers=writer[0], json={"share_open": False})
    assert await send(client, sam, ruth, pid) == 403


async def test_deleted_reported_or_blocked_and_it_is_gone(client: httpx.AsyncClient) -> None:
    writer, sam, ruth, pid = await three(client)
    await send(client, sam, ruth, pid)
    await client.delete(f"/v1/me/posts/{pid}", headers=writer[0])
    assert await waiting(client, ruth) == []
    assert "post_sent" not in await kinds(client, ruth[0])

    # she can report one from a space she isn't in, and it goes
    pid = await post(client, writer[0], text="Unkind words")
    await send(client, sam, ruth, pid)
    r = await client.post(
        "/v1/reports", headers=ruth[0], json={"kind": "post", "id": pid, "reason": "unkind"}
    )
    assert r.status_code < 300
    assert await waiting(client, ruth) == []

    # a block with the writer: Sam is told nothing, Ruth sees nothing
    await client.put(f"/v1/people/{ruth[1]}/block", headers=writer[0])
    pid = await post(client, writer[0], text="Another")
    assert await send(client, sam, ruth, pid) == 204
    assert await waiting(client, ruth) == []
    assert (await kinds(client, ruth[0])).count("post_sent") == 1  # only the reported one's line
