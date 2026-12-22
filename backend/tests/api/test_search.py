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


async def test_spelling_is_forgiven(client: httpx.AsyncClient) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    await post(client, b, text="Walked around Kampala after the rain.")
    # a space, a person and a post, each found with a letter missing or swapped
    spaces = (await client.get("/v1/spaces/search?q=nite owls", headers=a)).json()
    assert spaces and spaces[0]["id"] == "night-owls"
    people = (await client.get("/v1/people?q=quiet_fxo2", headers=a)).json()
    assert [p["handle"] for p in people][:1] == ["@quiet_fox2"]
    posts = (await client.get("/v1/posts/search?q=kampla", headers=a)).json()
    assert [p["text"] for p in posts] == ["Walked around Kampala after the rain."]
    # but not anything at all: unrelated words still find nothing
    assert (await client.get("/v1/posts/search?q=elephant", headers=a)).json() == []
    # very short searches only match as typed
    assert (await client.get("/v1/spaces/search?q=zq", headers=a)).json() == []


async def test_close_people_are_friends_you_are_in_touch_with_most(
    client: httpx.AsyncClient,
) -> None:
    from tests.api.test_circle import friends
    from tests.api.test_circle import person as circle_person

    me = await circle_person(client, 1, "night-owls")
    quiet = await circle_person(client, 2, "night-owls")
    chatty = await circle_person(client, 3, "night-owls")
    stranger = await circle_person(client, 4, "night-owls")  # shares a space, not a friend
    assert (await client.get("/v1/people/close", headers=me[0])).json() == []
    await friends(client, me, quiet)
    await friends(client, me, chatty)

    pid = await post(client, me[0], text="Anyone else up?")
    for words in ("Always.", "Me too."):
        r = await client.post(f"/v1/posts/{pid}/comments", headers=chatty[0], json={"text": words})
        assert r.status_code == 201, r.text
    await client.put(f"/v1/posts/{pid}/heart", headers=stranger[0])

    close = [p["id"] for p in (await client.get("/v1/people/close", headers=me[0])).json()]
    assert close == [chatty[1], quiet[1]]  # most in touch first; friends only


async def test_what_is_on_a_list_is_found_and_short_words_match_only_themselves(
    client: httpx.AsyncClient,
) -> None:
    a = bearer(await signup(client, 1))
    await client.post("/v1/spaces/night-owls/join", headers=a)
    plan = {"title": "Tonight's plan", "items": ["Tea, not coffee"]}
    r = await client.post(
        "/v1/posts", headers=a, json={"space_id": "night-owls", "kind": "list", "list": plan}
    )
    assert r.status_code == 201, r.text
    await post(client, a, text="This is a test.")
    found = (await client.get("/v1/posts/search?q=tea", headers=a)).json()
    assert [p["kind"] for p in found] == ["list"]
