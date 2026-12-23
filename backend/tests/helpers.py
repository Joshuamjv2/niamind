import io
import re
import uuid
from typing import Any

import httpx
from sqlalchemy import func, update

from app.db import SessionLocal
from app.modules.accounts.models import User
from app.modules.limits.models import AppLimit

PASSWORD = "correct horse battery"


def signup_body(n: int = 1, **over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "email": f"person{n}@example.com",
        "password": PASSWORD,
        "handle": f"quiet_fox{n}",
        "adult_18": True,
    }
    body.update(over)
    return body


async def signup(
    client: httpx.AsyncClient, n: int = 1, *, confirmed: bool = True, **over: Any
) -> dict[str, Any]:
    r = await client.post("/v1/auth/signup", json=signup_body(n, **over))
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    if confirmed:
        async with SessionLocal() as db:
            await db.execute(
                update(User)
                .where(User.id == uuid.UUID(data["user"]["id"]))
                .values(email_verified_at=func.now())
            )
            await db.commit()
    return data


def bearer(data: dict[str, Any]) -> dict[str, str]:
    return {"Authorization": f"Bearer {data['access_token']}"}


def code_from(mail_body: str) -> str:
    m = re.search(r"\b(\d{6})\b", mail_body)
    assert m, mail_body
    return m.group(1)


def make_image(
    fmt: str = "JPEG", size: tuple[int, int] = (900, 600), colour: str = "#d04030", **save: Any
) -> bytes:
    from PIL import Image

    buf = io.BytesIO()
    if fmt in {"PNG", "WEBP"} and save.pop("alpha", False):
        Image.new("RGBA", size, (200, 50, 50, 120)).save(buf, fmt, **save)  # half see-through
    else:
        Image.new("RGB", size, colour).save(buf, fmt, **save)
    return buf.getvalue()


async def spaces_open_at_once() -> None:
    """As if the team had turned off approving new spaces."""
    async with SessionLocal() as db:
        db.add(AppLimit(key="approve_spaces", value=0))
        await db.commit()
