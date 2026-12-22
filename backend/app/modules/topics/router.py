from typing import Annotated, Literal

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field

from app.modules.accounts.deps import CurrentUser, Session, StaffUser
from app.modules.teamlog import service as teamlog
from app.modules.topics import service
from app.modules.topics.service import AdminTopicOut, InterestsOut, SuggestionOut, TopicOut

router = APIRouter(tags=["topics"])
NO_CONTENT = Response(status_code=204)


Kind = Literal["enjoy", "life"]


class InterestsIn(BaseModel):
    topics: list[str] = Field(max_length=service.INTERESTS_MAX)
    # your own words, for things the list doesn't have yet (left out: unchanged)
    own: list[Annotated[str, Field(min_length=2, max_length=40)]] | None = Field(
        default=None, max_length=service.OWN_MAX
    )


class SpellingsIn(BaseModel):
    spellings: list[str] = Field(min_length=1, max_length=50)


class MergeIn(SpellingsIn):
    into: str  # the topic's slug


class AddFromIn(SpellingsIn):
    name: str = Field(min_length=2, max_length=40)
    kind: Kind = "enjoy"


class TopicIn(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    kind: Kind = "enjoy"


class TopicEditIn(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=40)
    hidden: bool | None = None
    position: int | None = Field(default=None, ge=0, le=1000)
    kind: Kind | None = None


@router.get("/v1/topics", response_model=list[TopicOut])
async def topics(db: Session, _: CurrentUser) -> list[TopicOut]:
    """What people and spaces can be about, in the order they're offered."""
    return await service.offered(db)


@router.get("/v1/me/interests", response_model=InterestsOut)
async def my_interests(db: Session, user: CurrentUser) -> InterestsOut:
    """The topics you picked, and words you wrote yourself. Private: nobody else ever sees them."""
    return await service.interests(db, user.id)


@router.put("/v1/me/interests", response_model=InterestsOut)
async def set_my_interests(body: InterestsIn, db: Session, user: CurrentUser) -> InterestsOut:
    """Replace your interests (none is fine). They only change which spaces are suggested to you."""
    return await service.set_interests(db, user.id, body.topics, body.own)


@router.get("/v1/admin/topics", response_model=list[AdminTopicOut])
async def admin_topics(db: Session, _: StaffUser) -> list[AdminTopicOut]:
    """Every topic, hidden ones too, with how many spaces are about each. The team only."""
    return await service.admin_list(db)


@router.post("/v1/admin/topics", response_model=TopicOut, status_code=201)
async def add_topic(body: TopicIn, db: Session, user: StaffUser) -> TopicOut:
    name = body.name.strip()
    teamlog.note(db, user, f"added the topic {teamlog.named(name)}")
    return TopicOut(id=await service.add(db, name, body.kind), name=name, kind=body.kind)


@router.patch("/v1/admin/topics/{slug}", status_code=204)
async def edit_topic(slug: str, body: TopicEditIn, db: Session, user: StaffUser) -> Response:
    """Rename, hide (no longer offered; spaces keep it) or move a topic."""
    await service.note_edit(db, user, slug, body.name.strip() if body.name else None, body.hidden)
    await service.edit(
        db,
        slug,
        name=body.name.strip() if body.name else None,
        hidden=body.hidden,
        position=body.position,
        kind=body.kind,
    )
    return NO_CONTENT


@router.get("/v1/admin/topics/suggestions", response_model=list[SuggestionOut])
async def suggestions(db: Session, _: StaffUser) -> list[SuggestionOut]:
    """Words people wrote themselves for their interests or their spaces, grouped, most people first."""
    return await service.suggestions(db)


@router.post("/v1/admin/topics/suggestions/merge", status_code=204)
async def merge(body: MergeIn, db: Session, _: StaffUser) -> Response:
    """These words mean an existing topic: everyone who wrote them gets it."""
    await service.merge(db, body.spellings, body.into)
    return Response(status_code=204)


@router.post("/v1/admin/topics/suggestions/add", response_model=TopicOut, status_code=201)
async def add_from(body: AddFromIn, db: Session, user: StaffUser) -> TopicOut:
    """Make these words a new topic for everyone, and give it to everyone who wrote them."""
    name = body.name.strip()
    teamlog.note(db, user, f"added the topic {teamlog.named(name)}")
    slug = await service.add(db, name, body.kind)
    await service.merge(db, body.spellings, slug)
    return TopicOut(id=slug, name=name, kind=body.kind)


@router.post("/v1/admin/topics/suggestions/dismiss", status_code=204)
async def dismiss(body: SpellingsIn, db: Session, _: StaffUser) -> Response:
    await service.dismiss(db, body.spellings)
    return Response(status_code=204)
