"""The photo limits the Niamind team sets in the app, and that they apply at once."""

import httpx
import pytest

from app.modules.media.storage import LocalStorage
from tests.api.test_media import start, upload
from tests.api.test_team import make_staff
from tests.helpers import bearer, make_image, signup

pytestmark = pytest.mark.usefixtures("seeded")


@pytest.fixture
async def team(client: httpx.AsyncClient, storage: LocalStorage) -> dict[str, str]:
    data = await signup(client, 1)
    await make_staff(data)
    h = bearer(data)
    assert (await client.post("/v1/spaces/night-owls/join", headers=h)).status_code == 200
    return h


async def test_only_the_team_sees_and_changes_them(
    client: httpx.AsyncClient, team: dict[str, str]
) -> None:
    other = bearer(await signup(client, 2))
    assert (await client.get("/v1/admin/limits", headers=other)).status_code == 404
    r = await client.put("/v1/admin/limits", headers=other, json={"values": {"per_post": 1}})
    assert r.status_code == 404

    got = {x["key"]: x for x in (await client.get("/v1/admin/limits", headers=team)).json()}
    assert set(got) == {"daily_uploads", "per_post", "space_photos", "album_photos"}
    assert got["per_post"]["value"] == got["per_post"]["default"] == 4
    assert (got["space_photos"]["value"], got["space_photos"]["max"]) == (6, 12)
    assert got["per_post"]["label"] == "Photos in one post"


async def test_ranges_are_kept_and_unknown_names_refused(
    client: httpx.AsyncClient, team: dict[str, str]
) -> None:
    r = await client.put("/v1/admin/limits", headers=team, json={"values": {"per_post": 0}})
    assert r.status_code == 422 and r.json()["error"]["code"] == "out_of_range"
    assert r.json()["error"]["details"] == {"key": "per_post", "min": 1, "max": 10}
    r = await client.put("/v1/admin/limits", headers=team, json={"values": {"videos": 3}})
    assert r.status_code == 422 and r.json()["error"]["code"] == "unknown_limit"
    # nothing half-saved
    got = {
        x["key"]: x["value"] for x in (await client.get("/v1/admin/limits", headers=team)).json()
    }
    assert got["per_post"] == 4


async def test_changes_apply_at_once_everywhere(
    client: httpx.AsyncClient, team: dict[str, str]
) -> None:
    r = await client.put(
        "/v1/admin/limits",
        headers=team,
        json={"values": {"per_post": 1, "daily_uploads": 3, "space_photos": 1, "album_photos": 10}},
    )
    assert r.status_code == 200
    assert {x["key"]: x["value"] for x in r.json()}["per_post"] == 1
    published = (await client.get("/v1/media/limits", headers=team)).json()
    assert (published["max_per_post"], published["daily_uploads"]) == (1, 3)
    assert (published["space_photos"], published["album_photos"]) == (1, 10)

    a = (await upload(client, team, make_image()))["id"]
    b = (await upload(client, team, make_image()))["id"]
    r = await client.post(
        "/v1/posts",
        headers=team,
        json={"space_id": "night-owls", "kind": "words", "text": "Two", "photos": [a, b]},
    )
    assert r.status_code == 422 and r.json()["error"]["code"] == "too_many_photos"
    r = await client.post(
        "/v1/spaces",
        headers=team,
        json={
            "title": "Quiet readers",
            "about": "Books, slowly, with tea and no pressure to finish anything at all.",
            "colour": "#FFF1C7",
            "photos": [a, b],
        },
    )
    assert r.status_code == 422 and r.json()["error"]["code"] == "too_many_photos"

    await upload(client, team, make_image())  # the third today
    data = make_image()
    r = await client.post(
        "/v1/media/uploads",
        json={"content_type": "image/jpeg", "size_bytes": len(data)},
        headers=team,
    )
    assert r.status_code == 429 and r.json()["error"]["details"] == {"limit": 3}

    # and back up again
    await client.put("/v1/admin/limits", headers=team, json={"values": {"daily_uploads": 50}})
    assert (await start(client, team, data))["id"]
