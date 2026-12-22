from datetime import datetime
from typing import Any

from fastapi import APIRouter, Response
from pydantic import BaseModel

from app.modules.accounts.deps import CurrentUser, Session
from app.modules.updates import service

router = APIRouter(prefix="/v1/updates", tags=["updates"])


class UpdateOut(BaseModel):
    id: str
    kind: str
    data: dict[str, Any]
    at: datetime
    new: bool


class UpdatesOut(BaseModel):
    items: list[UpdateOut]


class NewOut(BaseModel):
    new: bool


@router.get("", response_model=UpdatesOut)
async def mine(db: Session, user: CurrentUser) -> UpdatesOut:
    """Your updates from the last 60 days, newest first. `new` marks those since you last looked."""
    rows, seen = await service.recent(db, user.id)
    return UpdatesOut(
        items=[
            UpdateOut(
                id=str(u.id),
                kind=u.kind,
                data=u.data,
                at=u.created_at,
                new=seen is None or u.created_at > seen,
            )
            for u in rows
        ]
    )


@router.get("/new", response_model=NewOut)
async def anything_new(db: Session, user: CurrentUser) -> NewOut:
    """For the dot on the bell: is there anything since you last looked?"""
    return NewOut(new=await service.has_new(db, user.id))


@router.post("/seen", status_code=204)
async def seen(db: Session, user: CurrentUser) -> Response:
    await service.mark_seen(db, user.id)
    return Response(status_code=204)
