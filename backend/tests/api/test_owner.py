"""Members' emails: only Niamind's owner sees them, one person at a time, and nobody else's answer has them."""

import httpx
import pytest
from sqlalchemy import update

from app.config import get_settings
from app.db import SessionLocal
from app.modules.accounts.models import User
from tests.api.test_private import me
from tests.api.test_rooms import person
from tests.api.test_safety import staff

pytestmark = pytest.mark.usefixtures("seeded")


async def test_only_the_owner_sees_an_email(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "owner_email", "person1@example.com")
    owner, teammate = await staff(client, 1), await staff(client, 2)
    a, b = await person(client, 3, "night-owls"), await person(client, 4, "night-owls")
    url = f"/v1/people/{await me(client, a)}"
    card = (
        await client.get(url, headers=owner)
    ).json()  # in no space together: the owner still sees them
    assert card["email"] == "person3@example.com"
    assert "email" not in (await client.get(url, headers=b)).json()
    assert (await client.get(url, headers=teammate)).status_code == 404
    everyone = await client.get("/v1/admin/people", headers=owner)
    assert everyone.status_code == 200 and "@example.com" not in everyone.text  # never in a list


@pytest.mark.parametrize("lost", [{"is_staff": False}, {"email_verified_at": None}])
async def test_the_address_alone_is_not_enough(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch, lost: dict[str, object]
) -> None:
    monkeypatch.setattr(get_settings(), "owner_email", "person1@example.com")
    owner, a = await staff(client, 1), await person(client, 3, "night-owls")
    async with SessionLocal() as db:
        await db.execute(update(User).where(User.email == "person1@example.com").values(**lost))
        await db.commit()
    r = await client.get(f"/v1/people/{await me(client, a)}", headers=owner)
    assert r.status_code == 404


async def test_the_second_step_comes_first(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "owner_email", "person1@example.com")
    owner, a = await staff(client, 1), await person(client, 3, "night-owls")
    monkeypatch.setattr(get_settings(), "team_two_step", True)
    r = await client.get(f"/v1/people/{await me(client, a)}", headers=owner)
    assert r.status_code == 404
