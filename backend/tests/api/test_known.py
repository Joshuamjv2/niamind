"""People you know in a space: friends first, then people from your other spaces. Never a count."""

import httpx
import pytest

from tests.api.test_circle import friends
from tests.api.test_circle import person as someone

pytestmark = pytest.mark.usefixtures("seeded")


async def known(client: httpx.AsyncClient, h: dict[str, str], slug: str) -> dict[str, object]:
    s = (await client.get(f"/v1/spaces/{slug}", headers=h)).json()
    return {
        "names": [(k["person"]["id"], k["friend"], k["via"]) for k in s["known"]],
        "more": s["known_more"],
    }


async def test_friends_then_people_from_your_other_spaces(client: httpx.AsyncClient) -> None:
    me = await someone(client, 1, "night-owls", "slow-walks")
    friend = await someone(client, 2, "slow-walks", "animals")  # met in Slow walks
    owl = await someone(client, 3, "night-owls", "animals")  # you know them from Night owls
    stranger = await someone(client, 4, "animals")
    await friends(client, me, friend)

    seen = await known(client, me[0], "animals")
    assert seen == {
        "names": [(friend[1], True, None), (owl[1], False, "Night owls")],
        "more": False,
    }
    assert stranger[1] not in str(seen)
    # in the space you share, they're just there: nothing to point out
    assert (await known(client, me[0], "night-owls"))["names"] == []

    # it shows in lists too (Find a space)
    found = (await client.get("/v1/spaces", headers=me[0])).json()
    animals = next(s for s in found if s["id"] == "animals")
    assert [k["person"]["id"] for k in animals["known"]] == [friend[1], owl[1]]


async def test_never_more_than_three_and_never_someone_kept_apart(
    client: httpx.AsyncClient,
) -> None:
    me = await someone(client, 1, "night-owls")
    others = [await someone(client, n, "night-owls", "animals") for n in range(2, 7)]
    assert (await client.put(f"/v1/people/{others[0][1]}/block", headers=me[0])).status_code == 204
    seen = await known(client, me[0], "animals")
    assert len(seen["names"]) == 3 and seen["more"] is True  # type: ignore[arg-type]
    assert others[0][1] not in str(seen)
