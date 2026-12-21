from fastapi import APIRouter, Response
from pydantic import BaseModel, Field

from app.modules.accounts.deps import CurrentUser, Session, StaffUser
from app.modules.topics import service
from app.modules.topics.service import AdminTopicOut, TopicOut

router = APIRouter(tags=["topics"])
NO_CONTENT = Response(status_code=204)


class InterestsIn(BaseModel):
    topics: list[str] = Field(max_length=service.INTERESTS_MAX)


class TopicIn(BaseModel):
    name: str = Field(min_length=2, max_length=40)


class TopicEditIn(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=40)
    hidden: bool | None = None
    position: int | None = Field(default=None, ge=0, le=1000)


@router.get("/v1/topics", response_model=list[TopicOut])
async def topics(db: Session, _: CurrentUser) -> list[TopicOut]:
    """What people and spaces can be about, in the order they're offered."""
    return await service.offered(db)


@router.get("/v1/me/interests", response_model=list[str])
async def my_interests(db: Session, user: CurrentUser) -> list[str]:
    """The topics you picked. Private: nobody else ever sees them."""
    return await service.interests(db, user.id)


@router.put("/v1/me/interests", response_model=list[str])
async def set_my_interests(body: InterestsIn, db: Session, user: CurrentUser) -> list[str]:
    """Replace your interests (none is fine). They only change the order spaces and rooms are shown in."""
    return await service.set_interests(db, user.id, body.topics)


@router.get("/v1/admin/topics", response_model=list[AdminTopicOut])
async def admin_topics(db: Session, _: StaffUser) -> list[AdminTopicOut]:
    """Every topic, hidden ones too, with how many spaces are about each. The team only."""
    return await service.admin_list(db)


@router.post("/v1/admin/topics", response_model=TopicOut, status_code=201)
async def add_topic(body: TopicIn, db: Session, _: StaffUser) -> TopicOut:
    name = body.name.strip()
    return TopicOut(id=await service.add(db, name), name=name)


@router.patch("/v1/admin/topics/{slug}", status_code=204)
async def edit_topic(slug: str, body: TopicEditIn, db: Session, _: StaffUser) -> Response:
    """Rename, hide (no longer offered; spaces keep it) or move a topic."""
    await service.edit(
        db,
        slug,
        name=body.name.strip() if body.name else None,
        hidden=body.hidden,
        position=body.position,
    )
    return NO_CONTENT
