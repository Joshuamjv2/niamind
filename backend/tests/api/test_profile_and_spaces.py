import httpx

from app.db import SessionLocal
from app.modules.spaces.seed import SPACES, seed_spaces
from tests.helpers import bearer, signup


async def test_patch_profile(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    r = await client.patch(
        "/v1/me/profile",
        headers=bearer(data),
        json={
            "display_name": "Quiet fox",
            "bio": "Here quietly.",
            "about": "Slow walks and tea.",
            "avatar_drawn": {"bg": "#CBEAE4", "hair": "curly"},
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["display_name"] == "Quiet fox"
    assert body["profile"]["bio"] == "Here quietly."
    assert body["profile"]["avatar_drawn"] == {"bg": "#CBEAE4", "hair": "curly"}
    again = (await client.get("/v1/me", headers=bearer(data))).json()
    assert again["profile"]["about"] == "Slow walks and tea."


async def test_patch_only_changes_what_is_sent(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    await client.patch("/v1/me/profile", headers=bearer(data), json={"bio": "First"})
    r = await client.patch("/v1/me/profile", headers=bearer(data), json={"about": "Second"})
    assert r.json()["profile"] == {"bio": "First", "about": "Second", "avatar_drawn": None}


async def test_cannot_patch_protected_fields(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    for field in (
        {"handle": "newhandle"},
        {"email": "x@y.com"},
        {"is_staff": True},
        {"status": "active"},
    ):
        r = await client.patch("/v1/me/profile", headers=bearer(data), json=field)
        assert r.status_code == 422


async def test_profile_limits(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    assert (
        await client.patch("/v1/me/profile", headers=bearer(data), json={"bio": "x" * 81})
    ).status_code == 422
    assert (
        await client.patch("/v1/me/profile", headers=bearer(data), json={"about": "x" * 301})
    ).status_code == 422


async def test_profile_needs_auth(client: httpx.AsyncClient) -> None:
    assert (await client.patch("/v1/me/profile", json={"bio": "x"})).status_code == 401


async def test_spaces_need_auth(client: httpx.AsyncClient) -> None:
    assert (await client.get("/v1/spaces")).status_code == 401


async def test_spaces_list_is_seeded_and_has_no_counts(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    async with SessionLocal() as db:
        await seed_spaces(db)
    r = await client.get("/v1/spaces", headers=bearer(data))
    assert r.status_code == 200
    spaces = r.json()
    assert [s["id"] for s in spaces] == [s[0] for s in SPACES if s[5] == "open"]
    # no member counts on open spaces, ever
    assert all(s["members"] is None for s in spaces)


async def test_seed_twice_changes_nothing() -> None:
    async with SessionLocal() as db:
        first = await seed_spaces(db)
        second = await seed_spaces(db)
    assert first >= 0
    assert second == 0
