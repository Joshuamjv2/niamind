import uuid
from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel

from app.modules.accounts.deps import Session, StaffUser
from app.modules.teamlog import service

router = APIRouter(prefix="/v1/admin/log", tags=["admin"])


class ActionOut(BaseModel):
    id: uuid.UUID
    by: str
    did: str
    place: str
    at: datetime


class LogOut(BaseModel):
    actions: list[ActionOut]
    more: bool


@router.get("", response_model=LogOut)
async def log(db: Session, _: StaffUser, before: uuid.UUID | None = None) -> LogOut:
    """What the team did, newest first. There is no way to change or delete any of it."""
    rows, more = await service.page(db, before)
    return LogOut(
        actions=[
            ActionOut(
                id=a.id, by=a.by_name, did=a.did.replace("{person}", name), place=a.place, at=a.at
            )
            for a, name in rows
        ],
        more=more,
    )
