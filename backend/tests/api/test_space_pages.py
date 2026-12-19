"""Each space's public page: complete HTML for search engines and link previews, and a way in."""

from typing import Any

import httpx
import pytest

from app.config import get_settings
from tests.api.test_team import make_staff
from tests.helpers import bearer, signup

pytestmark = pytest.mark.usefixtures("seeded")

ABOUT = "A quiet place for people who read slowly <and like it> & say so."


async def started(client: httpx.AsyncClient) -> tuple[dict[str, str], str]:
    h = bearer(await signup(client, 1))
    r = await client.post(
        "/v1/spaces",
        headers=h,
        json={
            "title": "Slow readers",
            "about": ABOUT,
            "colour": "#FFF1C7",
            "rules": [{"title": "No spoilers", "detail": "Say which chapter."}],
        },
    )
    return h, r.json()["id"]


async def test_the_page_is_complete_and_safe(client: httpx.AsyncClient) -> None:
    _, slug = await started(client)
    r = await client.get(f"/p/spaces/{slug}")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/html")
    page = r.text
    assert "<h1>Slow readers</h1>" in page
    assert "&lt;and like it&gt; &amp; say so." in page  # their words, never their markup
    assert "<and like it>" not in page
    assert f'<link rel="canonical" href="http://localhost:5174/spaces/{slug}">' in page
    assert 'property="og:title" content="Slow readers on Niamind"' in page
    assert "<b>No spoilers</b><span>Say which chapter.</span>" in page
    # still forming, so the button says what really happens
    assert (
        f'href="{get_settings().frontend_url}/join/{slug}">Join the waiting list for Slow readers</a>'
        in page
    )
    csp = r.headers["content-security-policy"]
    assert "script-src" not in csp and "default-src 'none'" in csp  # no scripts run here at all
    # its look comes from the site it's shown on, www or not (niamind.com forwards to www)
    assert '<link rel="stylesheet" href="/space-page.css">' in page
    assert "style-src 'self'" in csp and "img-src 'self'" in csp and "{" not in csp
    assert "public" in r.headers["cache-control"]


async def test_an_open_space_says_join_and_shows_nothing_from_inside(
    client: httpx.AsyncClient,
) -> None:
    h = bearer(await signup(client, 2))
    await client.post("/v1/spaces/night-owls/join", headers=h)
    r = await client.post(
        "/v1/posts",
        headers=h,
        json={"space_id": "night-owls", "kind": "words", "text": "A very private night thought"},
    )
    assert r.status_code == 201
    page = (await client.get("/p/spaces/night-owls")).text
    assert ">Join Night owls</a>" in page
    assert "A very private night thought" not in page
    assert "person2" not in page.lower()


async def test_an_unknown_space_is_a_quiet_404(client: httpx.AsyncClient) -> None:
    r = await client.get("/p/spaces/nope-not-here")
    assert r.status_code == 404
    assert '<meta name="robots" content="noindex">' in r.text


async def test_the_sitemap_lists_every_space(client: httpx.AsyncClient) -> None:
    _, slug = await started(client)
    r = await client.get("/p/sitemap-spaces.xml")
    assert r.headers["content-type"].startswith("application/xml")
    assert f"<loc>http://localhost:5174/spaces/{slug}</loc>" in r.text
    assert "<loc>http://localhost:5174/spaces/night-owls</loc>" in r.text


async def test_joining_from_the_page_is_counted_for_the_team(client: httpx.AsyncClient) -> None:
    staff: dict[str, Any] = await signup(client, 3)
    await make_staff(staff)
    someone = bearer(await signup(client, 4))
    # the page you land on: one space, joined or not
    one = (await client.get("/v1/spaces/night-owls", headers=someone)).json()
    assert (one["id"], one["joined"]) == ("night-owls", False)
    await client.post("/v1/spaces/night-owls/join", headers=someone, json={"via": "page"})
    assert (await client.get("/v1/spaces/night-owls", headers=someone)).json()["joined"] is True
    other = bearer(await signup(client, 5))
    await client.post("/v1/spaces/night-owls/join", headers=other)
    spaces = (await client.get("/v1/admin/spaces", headers=bearer(staff))).json()
    owls = next(s for s in spaces if s["id"] == "night-owls")
    assert owls["from_page"] == 1
    bad = await client.post("/v1/spaces/night-owls/join", headers=other, json={"via": "ads"})
    assert bad.status_code == 422
