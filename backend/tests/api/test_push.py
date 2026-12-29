"""Phone notifications: a letter that has arrived, a friend request. Never at night, never to the wrong person."""

import json
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import delete, func, select, update

from app.config import get_settings
from app.db import SessionLocal
from app.modules.push import service, webpush
from app.modules.push.models import PushDevice, PushWaiting
from tests.api.test_circle import friends
from tests.api.test_circle import person as someone
from tests.api.test_gathering import join, number, start
from tests.api.test_safety import staff

REAL_WAIT = service.wait_until
pytestmark = pytest.mark.usefixtures("seeded")


@pytest.fixture(autouse=True)
def _key(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(get_settings(), "vapid_private_key", webpush.new_private_key())
    monkeypatch.setattr(
        service, "wait_until", lambda now, tz: None
    )  # daytime, unless a test says so
    yield


class Browser:
    """A pretend phone: it has its own keys, and opens what it's sent like a real browser would."""

    def __init__(self, n: int) -> None:
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.auth = b"0123456789abcdef"
        self.endpoint = f"https://fcm.googleapis.com/fcm/send/{n}"
        self.p256dh = webpush.b64(webpush._point(self.key.public_key()))

    def body(self, **over: Any) -> dict[str, Any]:
        return {
            "endpoint": self.endpoint,
            "p256dh": self.p256dh,
            "auth": webpush.b64(self.auth),
            **over,
        }

    def open(self, data: bytes) -> dict[str, str]:
        salt, theirs, sealed = data[:16], data[21:86], data[86:]
        shared = self.key.exchange(
            ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), theirs)
        )
        info = b"WebPush: info\x00" + webpush.unb64(self.p256dh) + theirs + b"\x01"
        prk = webpush._mac(salt, webpush._mac(webpush._mac(self.auth, shared), info))
        key = webpush._mac(prk, b"Content-Encoding: aes128gcm\x00\x01")[:16]
        nonce = webpush._mac(prk, b"Content-Encoding: nonce\x00\x01")[:12]
        out: dict[str, str] = json.loads(AESGCM(key).decrypt(nonce, sealed, None).rstrip(b"\x02"))
        return out


class Post:
    """The browser makers' services, answering whatever a test wants."""

    def __init__(self, status: int = 201) -> None:
        self.status = status
        self.got: list[httpx.Request] = []
        self.http = httpx.AsyncClient(transport=httpx.MockTransport(self._take))

    def _take(self, r: httpx.Request) -> httpx.Response:
        self.got.append(r)
        return httpx.Response(self.status)

    async def round(self) -> int:
        async with SessionLocal() as db:
            return await service.send_due(db, self.http)


async def hurry() -> None:
    """Skip to when everything waiting is due."""
    async with SessionLocal() as db:
        await db.execute(
            update(PushWaiting).values(due_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        await db.commit()


async def waiting() -> int:
    async with SessionLocal() as db:
        return await db.scalar(select(func.count()).select_from(PushWaiting)) or 0


async def turn_on(client: httpx.AsyncClient, h: dict[str, str], b: Browser, **over: Any) -> None:
    r = await client.put("/v1/push/device", headers=h, json=b.body(**over))
    assert r.status_code == 204, r.text


def test_locks_exactly_like_the_standard() -> None:
    """The worked example in RFC 8291, appendix A."""
    sealed = webpush.lock(
        b"When I grow up, I want to be a watermelon",
        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        "BTBZMqHH6r4Tts7J_aSIgg",
        salt=webpush.unb64("DGv6ra1nlYgDCS1FRnbzlw"),
        once=webpush._private("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
    )
    assert webpush.b64(sealed) == (
        "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6Tlz"
        "AC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
    )


async def test_a_request_and_a_letter_reach_the_phone(client: httpx.AsyncClient) -> None:
    a, b = await someone(client, 1, "night-owls"), await someone(client, 2, "night-owls")
    phone, tablet, post = Browser(1), Browser(2), Post()
    await turn_on(client, b[0], phone)
    await turn_on(client, b[0], tablet, hide_names=True)

    await client.post("/v1/circle/requests", headers=a[0], json={"to": b[1]})
    assert await post.round() == 2
    who = (await client.get("/v1/me", headers=a[0])).json()["display_name"]
    by = {str(r.url): r for r in post.got}
    assert phone.open(by[phone.endpoint].content)["body"] == f"{who} asked to be friends"
    assert tablet.open(by[tablet.endpoint].content)["body"] == "Someone asked to be friends"
    r = by[phone.endpoint]
    token = r.headers["authorization"].split("t=")[1].split(",")[0]
    key = webpush._ours(get_settings().vapid_private_key or "")[0].public_key()
    claims = jwt.decode(token, key, algorithms=["ES256"], audience="https://fcm.googleapis.com")
    assert claims["sub"].startswith("mailto:") and r.headers["content-encoding"] == "aes128gcm"
    assert await post.round() == 0 and await waiting() == 0  # once only

    rid = (await client.get("/v1/circle", headers=b[0])).json()["requests"][0]["id"]
    await client.post(f"/v1/circle/requests/{rid}/accept", headers=b[0])
    await client.post("/v1/letters", headers=a[0], json={"to": b[1], "body": "Hello you."})
    post.got.clear()
    assert await post.round() == 0  # still on its way
    await hurry()
    assert await post.round() == 2
    assert phone.open({str(r.url): r for r in post.got}[phone.endpoint].content) == {
        "body": f"A letter from {who} is here",
        "url": "/circle",
        "tag": phone.open({str(r.url): r for r in post.got}[phone.endpoint].content)["tag"],
    }


async def test_not_sent_when_it_no_longer_matters(client: httpx.AsyncClient) -> None:
    a, b = await someone(client, 1, "night-owls"), await someone(client, 2, "night-owls")
    post = Post()
    await turn_on(client, b[0], Browser(1))
    await client.post("/v1/circle/requests", headers=a[0], json={"to": b[1]})
    rid = (await client.get("/v1/circle", headers=b[0])).json()["requests"][0]["id"]
    await client.post(f"/v1/circle/requests/{rid}/accept", headers=b[0])  # already answered
    await client.post("/v1/letters", headers=a[0], json={"to": b[1], "body": "Hello you."})
    await client.put(f"/v1/people/{a[1]}/block", headers=b[0])  # so the letter never arrives
    await hurry()
    assert await post.round() == 0 and post.got == [] and await waiting() == 0


async def test_quiet_at_night(client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    a, b = await someone(client, 1, "night-owls"), await someone(client, 2, "night-owls")
    quiet, loud, post = Browser(1), Browser(2), Post()
    await turn_on(client, b[0], quiet)
    await turn_on(client, b[0], loud, quiet=False)
    morning = datetime.now(UTC) + timedelta(hours=6)
    monkeypatch.setattr(service, "wait_until", lambda now, tz: morning)
    await client.post("/v1/circle/requests", headers=a[0], json={"to": b[1]})
    assert await post.round() == 1 and str(post.got[0].url) == loud.endpoint
    async with SessionLocal() as db:
        [w] = list(await db.scalars(select(PushWaiting)))
        assert w.due_at == morning and w.device_id is not None
    monkeypatch.setattr(service, "wait_until", lambda now, tz: None)
    await hurry()
    assert await post.round() == 1 and str(post.got[-1].url) == quiet.endpoint


@pytest.mark.parametrize(
    ("utc", "zone", "until"),
    [
        ("2026-12-22T09:00", "Africa/Kampala", None),  # noon
        ("2026-12-22T19:30", "Africa/Kampala", "2026-12-23T04:00"),  # 22:30
        ("2026-12-22T01:00", "Africa/Kampala", "2026-12-22T04:00"),  # 04:00
        ("2026-12-22T04:00", "Africa/Kampala", None),  # 07:00 exactly
        ("2026-12-22T09:00", "America/New_York", "2026-12-22T12:00"),  # 04:00 there
    ],
)
def test_when_it_is_night(utc: str, zone: str, until: str | None) -> None:
    got = REAL_WAIT(datetime.fromisoformat(utc).replace(tzinfo=UTC), zone)
    assert got == (datetime.fromisoformat(until).replace(tzinfo=UTC) if until else None)


async def test_gone_phones_are_forgotten_and_busy_ones_tried_again(
    client: httpx.AsyncClient,
) -> None:
    a, b = await someone(client, 1, "night-owls"), await someone(client, 2, "night-owls")
    await turn_on(client, b[0], Browser(1))
    await client.post("/v1/circle/requests", headers=a[0], json={"to": b[1]})
    busy = Post(503)
    for _ in range(service.TRIES):
        assert await busy.round() == 0
        await hurry()
    assert len(busy.got) == service.TRIES and await waiting() == 0  # then it gives up
    c = await someone(client, 3, "night-owls")
    await client.post("/v1/circle/requests", headers=c[0], json={"to": b[1]})
    await Post(410).round()
    async with SessionLocal() as db:
        assert (await db.scalars(select(PushDevice))).all() == []


async def test_a_browser_belongs_to_whoever_is_signed_in(client: httpx.AsyncClient) -> None:
    a, b = await someone(client, 1, "night-owls"), await someone(client, 2, "night-owls")
    shared = Browser(1)
    await turn_on(client, a[0], shared)
    # someone else can't turn it off, but once they sign in there and turn it on, it's theirs alone
    await client.post("/v1/push/device/off", headers=b[0], json={"endpoint": shared.endpoint})
    async with SessionLocal() as db:
        assert await db.scalar(select(PushDevice.user_id)) == uuid.UUID(a[1])
    await turn_on(client, b[0], shared)
    async with SessionLocal() as db:
        assert list(await db.scalars(select(PushDevice.user_id))) == [uuid.UUID(b[1])]
    # signing out everywhere ends it
    assert (await client.post("/v1/auth/logout-all", headers=b[0])).status_code == 204
    async with SessionLocal() as db:
        assert (await db.scalars(select(PushDevice))).all() == []


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://fcm.googleapis.com/x",
        "https://127.0.0.1/x",
        "https://postgres:5432/x",
        "https://fcm.googleapis.com.evil.test/x",
        "https://evilpush.apple.com/x",
        "https://fcm.googleapis.com@evil.test/x",
        "https://fcm.googleapis.com:8443/x",
        "https://[bad/x",
    ],
)
async def test_only_real_services(client: httpx.AsyncClient, endpoint: str) -> None:
    a = await someone(client, 1)
    r = await client.put("/v1/push/device", headers=a[0], json=Browser(1).body(endpoint=endpoint))
    assert r.status_code == 422


async def test_off_until_the_key_is_set(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    a, b = await someone(client, 1, "night-owls"), await someone(client, 2, "night-owls")
    assert (await client.get("/v1/push", headers=a[0])).json()["key"]
    monkeypatch.setattr(get_settings(), "vapid_private_key", None)
    assert (await client.get("/v1/push", headers=a[0])).json() == {"key": None}
    r = await client.put("/v1/push/device", headers=a[0], json=Browser(1).body())
    assert r.status_code == 503
    await friends(client, a, b)
    assert await waiting() == 0


async def test_a_sent_post_and_an_invitation_to_a_space(client: httpx.AsyncClient) -> None:
    a, b = await someone(client, 1, "night-owls"), await someone(client, 2, "night-owls")
    await friends(client, a, b)
    async with SessionLocal() as db:
        await db.execute(delete(PushWaiting))
        await db.commit()
    phone, tablet, post = Browser(1), Browser(2), Post()
    await turn_on(client, b[0], phone)
    await turn_on(client, b[0], tablet, hide_names=True)
    who = (await client.get("/v1/me", headers=a[0])).json()["display_name"]

    async def said() -> tuple[dict[str, str], dict[str, str]]:
        post.got.clear()
        assert await post.round() == 2
        by = {str(r.url): r.content for r in post.got}
        return phone.open(by[phone.endpoint]), tablet.open(by[tablet.endpoint])

    made = await client.post(
        "/v1/posts", headers=a[0], json={"space_id": "night-owls", "kind": "words", "text": "hi"}
    )
    pid = made.json()["id"]
    r = await client.post(f"/v1/posts/{pid}/send", headers=a[0], json={"to": [b[1]]})
    assert r.status_code < 300, r.text
    named, hidden = await said()
    assert named["body"] == f"{who} sent you a post" and named["url"].startswith("/sent/")
    assert hidden["body"] == "Someone sent you a post"

    await client.post("/v1/spaces/slow-mornings/join", headers=a[0], json={"agree_rules": True})
    invite = {"to": [b[1]]}
    r = await client.post("/v1/spaces/slow-mornings/invites", headers=a[0], json=invite)
    assert r.status_code == 204
    named, hidden = await said()
    assert named["body"].startswith(f"{who} invited you to ")
    assert named["url"] == "/space/slow-mornings" and who not in hidden["body"]
    await client.post("/v1/spaces/slow-mornings/invites", headers=a[0], json=invite)
    assert await waiting() == 0  # only the first time


async def test_everyone_waiting_hears_when_their_space_opens(client: httpx.AsyncClient) -> None:
    team = await staff(client, 9)
    a, b = await someone(client, 1), await someone(client, 2)
    await number(client, team, 2)
    await start(client, team, a[0])
    here, there, post = Browser(1), Browser(2), Post()
    await turn_on(client, a[0], here)
    await turn_on(client, b[0], there)
    await hurry()
    assert await post.round() == 0  # approved, but it isn't open yet
    await join(client, b[0])
    assert await post.round() == 1  # not the one who just came in
    got = here.open(post.got[0].content)
    assert (got["body"], got["url"]) == ("Early runners is open", "/out-there?space=early-runners")


async def test_the_one_who_asked_hears_you_are_friends(client: httpx.AsyncClient) -> None:
    a, b = await someone(client, 1, "night-owls"), await someone(client, 2, "night-owls")
    phone, post = Browser(1), Post()
    await turn_on(client, a[0], phone)
    await friends(client, a, b)  # a asks, b says yes
    who = (await client.get("/v1/me", headers=b[0])).json()["display_name"]
    assert await post.round() == 1
    got = phone.open(post.got[0].content)
    assert (got["body"], got["url"]) == (f"You and {who} are friends now", f"/people/{b[1]}")
    items = (await client.get("/v1/updates", headers=a[0])).json()["items"]
    assert (items[0]["kind"], items[0]["data"]) == ("friend_yes", {"who": who, "person": b[1]})
    # the one who said yes isn't told about their own yes
    items = (await client.get("/v1/updates", headers=b[0])).json()["items"]
    assert [u["kind"] for u in items] == ["friend_request"]
