import re
import uuid
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field

from app.modules.accounts import devices
from app.modules.accounts.deps import Client, Session, StaffUser
from app.modules.problems import service, words
from app.modules.problems.catch import DETAIL_MAX, Seen, clean, fingerprint
from app.redis import Cache
from app.security import ratelimit

router = APIRouter(prefix="/v1/problems", tags=["problems"])
admin = APIRouter(prefix="/v1/admin/problems", tags=["admin"])
PER_ADDRESS, PER_EVERYONE, HOUR = 10, 300, 3600


class CrashIn(BaseModel):
    """What the app says about its own crash. Nothing about who, and nothing they wrote."""

    crashed: bool = True  # false: something failed, but the screen stayed
    screen: str = Field(max_length=80, pattern=r"^[\w/$.\-]*$")
    error: str = Field(max_length=60, pattern=r"^[\w$. ]*$")
    message: str = Field(default="", max_length=300)
    steps: str = Field(default="", max_length=3000)


# anything in quotes may be something someone wrote (a page that wasn't valid JSON, say)
_QUOTED = re.compile(r"[\"“`].*[\"”`]", re.S)


@router.post("", status_code=204)
async def crash(body: CrashIn, db: Session, redis: Cache, client: Client) -> Response:
    """The app crashed. Open to anyone, since it can happen before signing in; so there are ceilings."""
    await ratelimit.enforce(redis, f"rl:crash:{client.ip}", PER_ADDRESS, HOUR)
    await ratelimit.enforce(redis, "rl:crash", PER_EVERYONE, HOUR)
    message = clean(_QUOTED.sub("…", body.message)).strip()
    device, _ = devices.describe(client.user_agent)
    detail = "\n".join(
        x for x in (body.screen, f"{body.error}: {message}", clean(body.steps).strip()) if x
    )
    # not where in the code: that changes with every new version of the app
    print_ = fingerprint("app", str(body.crashed), body.screen, body.error, message)
    title = words.of_screen(body.screen, body.crashed)
    await service.from_app(db, Seen(print_, "app", title, device, detail[:DETAIL_MAX]))
    return Response(status_code=204)


class ProblemOut(BaseModel):
    id: uuid.UUID
    source: Literal["server", "app"]
    title: str
    place: str
    detail: str
    times: int
    last_at: datetime


class FixedOut(BaseModel):
    id: uuid.UUID
    title: str
    by: str
    at: datetime


class ProblemsOut(BaseModel):
    to_look_at: list[ProblemOut]
    fixed: list[FixedOut]


@admin.get("", response_model=ProblemsOut)
async def problems(db: Session, _: StaffUser) -> ProblemsOut:
    todo, fixed = await service.listed(db)
    return ProblemsOut(
        to_look_at=[ProblemOut.model_validate(p, from_attributes=True) for p in todo],
        fixed=[
            FixedOut(id=p.id, title=p.title, by=by, at=p.fixed_at) for p, by in fixed if p.fixed_at
        ],
    )


@admin.post("/{problem_id}/fixed", status_code=204)
async def fixed(problem_id: uuid.UUID, db: Session, user: StaffUser) -> Response:
    await service.fix(db, problem_id, user.id)
    return Response(status_code=204)
