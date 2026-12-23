import httpx
import pytest

from app.mailer import ConsoleMailer
from tests.helpers import bearer, code_from, signup


async def test_verify_email_flow(client: httpx.AsyncClient, mailer: ConsoleMailer) -> None:
    data = await signup(client, confirmed=False)
    code = code_from(mailer.outbox[0].body)
    bad = await client.post(
        "/v1/auth/email/verify",
        headers=bearer(data),
        json={"code": "000000" if code != "000000" else "111111"},
    )
    assert bad.status_code == 400
    r = await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": code})
    assert r.status_code == 200
    assert r.json()["email_verified"] is True
    assert (await client.get("/v1/me", headers=bearer(data))).json()["email_verified"] is True


async def test_resend_code(client: httpx.AsyncClient, mailer: ConsoleMailer) -> None:
    data = await signup(client, confirmed=False)
    r = await client.post("/v1/auth/email/send-code", headers=bearer(data))
    assert r.status_code == 202
    assert len(mailer.outbox) == 2
    code = code_from(mailer.outbox[-1].body)
    assert (
        await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": code})
    ).status_code == 200


async def test_resend_after_verified_sends_nothing(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    data = await signup(client, confirmed=False)
    code = code_from(mailer.outbox[0].body)
    await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": code})
    mailer.outbox.clear()
    assert (await client.post("/v1/auth/email/send-code", headers=bearer(data))).status_code == 202
    assert mailer.outbox == []


async def test_code_must_be_six_digits(client: httpx.AsyncClient) -> None:
    data = await signup(client, confirmed=False)
    r = await client.post("/v1/auth/email/verify", headers=bearer(data), json={"code": "12ab56"})
    assert r.status_code == 422


async def test_verification_requires_sign_in(client: httpx.AsyncClient) -> None:
    assert (await client.post("/v1/auth/email/verify", json={"code": "123456"})).status_code == 401


SPACE = {
    "title": "Bakers",
    "about": "Bread, cakes and slow Sunday mornings in the kitchen.",
    "colour": "#FBD8C4",
}


@pytest.mark.usefixtures("seeded")
async def test_reaching_people_needs_a_confirmed_email(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    other = (await signup(client, 2))["user"]["id"]
    me = bearer(await signup(client, 1, confirmed=False))
    # looking around, joining and the journal are open to everyone
    assert (await client.post("/v1/spaces/night-owls/join", headers=me)).status_code == 200
    assert (await client.get("/v1/feed", headers=me)).status_code == 200
    page = {"entries": [{"id": "p1", "kind": "journal", "row": {"id": "p1", "text": "x"}}]}
    assert (await client.put("/v1/journal/entries", headers=me, json=page)).status_code == 200

    post = {"space_id": "night-owls", "kind": "words", "text": "Still up"}
    nobody = "00000000-0000-0000-0000-000000000001"
    tries = [
        ("/v1/posts", post),
        (f"/v1/posts/{nobody}/comments", {"text": "hi"}),
        (f"/v1/posts/{nobody}/share", {}),
        (f"/v1/posts/{nobody}/send", {"to": [other]}),
        ("/v1/rooms", {}),
        ("/v1/me/room/messages", {"text": "hi"}),
        ("/v1/me/room/voice?secs=1", {}),
        ("/v1/me/room/notes", {"text": "hi"}),
        ("/v1/circle/requests", {"to": other}),
        ("/v1/letters", {"to": other, "body": "Dear you"}),
        ("/v1/spaces", SPACE),
        ("/v1/spaces/night-owls/invites", {"to": [other]}),
    ]
    for url, body in tries:
        r = await client.post(url, headers=me, json=body)
        assert (r.status_code, r.json()["error"]["code"]) == (403, "confirm_email"), url

    code = code_from(mailer.outbox[-1].body)
    await client.post("/v1/auth/email/verify", headers=me, json={"code": code})
    assert (await client.post("/v1/posts", headers=me, json=post)).status_code == 201


async def test_asking_again_uses_the_code_already_on_its_way(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    me = bearer(await signup(client, confirmed=False))
    url = "/v1/auth/email/send-code"
    assert (await client.post(f"{url}?if_needed=true", headers=me)).status_code == 202
    assert len(mailer.outbox) == 1
    for _ in range(5):  # guessed away: it's no use any more
        await client.post("/v1/auth/email/verify", headers=me, json={"code": "000000"})
    await client.post(f"{url}?if_needed=true", headers=me)
    assert len(mailer.outbox) == 2


async def test_a_mistyped_address_can_be_put_right(
    client: httpx.AsyncClient, mailer: ConsoleMailer
) -> None:
    await signup(client, 2)
    me = bearer(await signup(client, 1, confirmed=False))
    old = code_from(mailer.outbox[-1].body)
    url = "/v1/auth/email/correct"
    r = await client.post(url, headers=me, json={"email": "person2@example.com"})
    assert r.json()["error"]["code"] == "email_taken"
    assert (await client.post(url, headers=me, json={"email": "nope"})).status_code == 422
    r = await client.post(url, headers=me, json={"email": "Real@Example.com"})
    assert (r.json()["email"], r.json()["email_verified"]) == ("real@example.com", False)
    assert mailer.outbox[-1].to == "real@example.com"
    code = code_from(mailer.outbox[-1].body)
    if old != code:
        r = await client.post("/v1/auth/email/verify", headers=me, json={"code": old})
        assert r.status_code == 400
    r = await client.post("/v1/auth/email/verify", headers=me, json={"code": code})
    assert r.json()["email_verified"] is True
    # confirmed: it can't be swapped this way any more
    r = await client.post(url, headers=me, json={"email": "other@example.com"})
    assert r.json()["error"]["code"] == "already_confirmed"
