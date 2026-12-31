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
            "avatar_drawn": {"bg": "#cbeae4", "hair": "locs_short", "beard": "beard"},
        },
    )
    assert r.status_code == 200
    body = r.json()
    assert body["display_name"] == "Quiet fox"
    assert body["profile"]["bio"] == "Here quietly."
    assert body["profile"]["avatar_drawn"] == {
        "bg": "#CBEAE4",
        "hair": "locs_short",
        "beard": "beard",
    }
    face = body["profile"]["avatar"]
    assert (face["bg"], face["hair"], face["beard"]) == ("#CBEAE4", "locs_short", "beard")
    assert (
        len(face) == 15 and face["ours"] is False
    )  # the parts they did not choose come from their plain face
    again = (await client.get("/v1/me", headers=bearer(data))).json()
    assert again["profile"]["about"] == "Slow walks and tea."


async def test_patch_only_changes_what_is_sent(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    await client.patch("/v1/me/profile", headers=bearer(data), json={"bio": "First"})
    r = await client.patch("/v1/me/profile", headers=bearer(data), json={"about": "Second"})
    profile = r.json()["profile"]
    assert (profile["bio"], profile["about"], profile["avatar_drawn"]) == ("First", "Second", None)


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
    assert not any("member" in key for s in spaces for key in s)


async def test_seed_twice_changes_nothing() -> None:
    async with SessionLocal() as db:
        first = await seed_spaces(db)
        second = await seed_spaces(db)
    assert first >= 0
    assert second == 0


async def test_face_only_takes_real_choices(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    for bad in (
        {"hair": "mohawk"},
        {"bg": "red"},
        {"bg": "#12345"},
        {"skin": "#FFFFFF;background:url(x)"},
        {"top": "url(javascript:alert(1))"},
        {"look": "photo"},
        {"beard": "<b>"},
    ):
        r = await client.patch("/v1/me/profile", headers=bearer(data), json={"avatar_drawn": bad})
        assert r.status_code == 422, bad


async def test_plain_face_is_steady_and_shows_to_others(client: httpx.AsyncClient) -> None:
    a = await signup(client)
    first = (await client.get("/v1/me", headers=bearer(a))).json()["profile"]["avatar"]
    again = (await client.get("/v1/me", headers=bearer(a))).json()["profile"]["avatar"]
    assert first == again
    assert (first["beard"], first["glasses"], first["earrings"]) == ("none", "none", "none")


async def test_the_app_says_which_time_zone_you_are_in(client: httpx.AsyncClient) -> None:
    data = await signup(client)
    assert data["user"]["timezone"] == "Africa/Kampala"  # until the app says
    url, me = "/v1/me/profile", bearer(data)
    r = await client.patch(url, headers=me, json={"timezone": "America/Chicago"})
    assert r.status_code == 200 and r.json()["timezone"] == "America/Chicago"
    for wrong in ("Mars/Base", "../etc/passwd", ""):
        assert (await client.patch(url, headers=me, json={"timezone": wrong})).status_code == 422
    assert (await client.get("/v1/me", headers=me)).json()["timezone"] == "America/Chicago"
