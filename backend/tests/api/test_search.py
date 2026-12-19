"""One search box: spaces (yours included), people you could know, and posts you can already see."""

import httpx
import pytest

from tests.api.test_posts import person, post
from tests.helpers import bearer, signup

pytestmark = pytest.mark.usefixtures("seeded")


async def test_spaces_include_the_ones_you_are_in(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    got = (await client.get("/v1/spaces/search?q=night", headers=a)).json()
    assert got[0]["id"] == "night-owls" and got[0]["joined"] is True
    assert (await client.get("/v1/spaces/search?q=", headers=a)).json() == []


async def test_people_only_from_your_spaces_and_circle(client: httpx.AsyncClient) -> None:
    a_data = await signup(client, 1)
    a = bearer(a_data)
    await client.post("/v1/spaces/night-owls/join", headers=a)
    b_data = await signup(client, 2)
    await client.post("/v1/spaces/night-owls/join", headers=bearer(b_data))
    stranger = await signup(client, 3)
    b_handle, s_handle = b_data["user"]["handle"], stranger["user"]["handle"]

    found = (await client.get(f"/v1/people?q={b_handle[:6]}", headers=a)).json()
    handles = [p["handle"] for p in found]
    assert f"@{b_handle}" in handles  # shares a space
    assert f"@{s_handle}" not in handles  # a stranger never turns up
    assert f"@{a_data['user']['handle']}" not in handles  # nor you
    assert (await client.get(f"/v1/people?q=@{b_handle}", headers=a)).json()[0][
        "handle"
    ] == f"@{b_handle}"


async def test_posts_only_the_ones_you_can_already_see(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    c = await person(client, 3, "animals")
    await post(client, b, text="Thunder all night, couldn't sleep.")
    await post(client, c, text="Thunder scares the dog.", space_id="animals")
    got = (await client.get("/v1/posts/search?q=thunder", headers=a)).json()
    assert [p["text"] for p in got] == ["Thunder all night, couldn't sleep."]
    assert (
        await client.get("/v1/posts/search?q=t", headers=a)
    ).json() == []  # too short to mean anything
