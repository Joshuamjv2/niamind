"""Adding someone to look after a space: the start of a name brings up people in it."""

import httpx
import pytest

from tests.api.test_report_copies import keeper_of
from tests.api.test_rooms import person

pytestmark = pytest.mark.usefixtures("seeded")
URL = "/v1/spaces/night-owls/could-keep"


async def test_people_in_the_space_come_up_while_typing(client: httpx.AsyncClient) -> None:
    keeper = await keeper_of(client, 1)
    inside = await person(client, 2, "night-owls")
    outside = await person(client, 3)
    mine, theirs, other = [
        (await client.get("/v1/me", headers=h)).json()["handle"].lstrip("@")
        for h in (keeper, inside, outside)
    ]

    async def found(q: str) -> list[str]:
        r = await client.get(URL, headers=keeper, params={"q": q})
        assert r.status_code == 200, r.text
        return [p["handle"] for p in r.json()]

    assert f"@{theirs}" in await found(theirs[:2])  # two letters are enough
    assert f"@{theirs}" in await found(f"@{theirs}")
    assert f"@{mine}" not in await found(mine)  # looks after it already
    assert f"@{other}" not in await found(other)  # not in the space
    assert await found("") == []
    # only for those who look after it
    assert (await client.get(URL, headers=inside, params={"q": "a"})).status_code == 403
    # picked: they look after it, and don't come up again
    r = await client.post(
        "/v1/spaces/night-owls/keepers", headers=keeper, json={"handle": f"@{theirs}"}
    )
    assert r.status_code == 204 and f"@{theirs}" not in await found(theirs)
