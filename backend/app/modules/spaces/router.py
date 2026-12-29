from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Response

from app.config import get_settings
from app.errors import AppError
from app.mailer import Mail, Mailer, get_mailer, send_quietly
from app.modules.accounts.deps import ConfirmedUser, CurrentUser, Session, StaffUser
from app.modules.accounts.people import PersonOut
from app.modules.rooms import service as rooms
from app.modules.spaces import approving, asking, invites, service
from app.modules.spaces.schemas import (
    AdminSpaceOut,
    AnswerAsksIn,
    ApprovingIO,
    AskIn,
    CreatedOut,
    CreateSpaceIn,
    InviteIn,
    JoinIn,
    JoinOut,
    KeeperIn,
    NameIn,
    SayNoIn,
    SeenIn,
    ShownIn,
    SpaceOut,
    UpdateSpaceIn,
)
from app.modules.spaces.service import get_by_slug
from app.modules.teamlog import service as teamlog
from app.redis import Cache
from app.security import ratelimit

router = APIRouter(prefix="/v1/spaces", tags=["spaces"])
Mailing = Annotated[Mailer, Depends(get_mailer)]


def _post(tasks: BackgroundTasks, mailer: Mailer, mails: list[Mail | None]) -> None:
    for m in mails:
        if m is not None:
            tasks.add_task(send_quietly, mailer, m)


@router.get("", response_model=list[SpaceOut])
async def list_spaces(
    db: Session, user: CurrentUser, joined: bool = Query(default=False)
) -> list[SpaceOut]:
    """Open spaces: all of them, or (joined=true) the ones you are in. No member counts, by design."""
    return await service.list_spaces(db, user.id, joined=joined, staff=user.acts_as_staff)


@router.get("/discover", response_model=list[SpaceOut])
async def discover(
    db: Session, user: CurrentUser, q: str = Query(default="", max_length=60)
) -> list[SpaceOut]:
    """Spaces you could join, plus the ones you started that aren't open yet."""
    return await service.discover(db, user.id, q, staff=user.acts_as_staff)


@router.post("", response_model=CreatedOut, status_code=201)
async def create_space(
    body: CreateSpaceIn,
    db: Session,
    user: ConfirmedUser,
    redis: Cache,
    tasks: BackgroundTasks,
    mailer: Mailing,
) -> CreatedOut:
    """Start a space. It waits for the team to say yes, unless the team turned that off. The team's opens now."""
    if not user.acts_as_staff:
        await ratelimit.enforce(
            redis, f"rl:space-create:{user.id}", get_settings().spaces_created_per_day, 86_400
        )
    opens = user.acts_as_staff or not await approving.is_on(db)
    space = await service.create(db, user.id, body, staff=user.acts_as_staff, opens=opens)
    mails = [] if opens else await approving.ask(db, space, user)
    await db.commit()
    _post(tasks, mailer, [*mails])
    return CreatedOut(id=space.slug, status="open" if opens else "waiting")


@router.post("/seen", status_code=204)
async def seen(body: SeenIn, db: Session, user: CurrentUser) -> Response:
    """You've looked at the posts in these: `fresh` stays off until something newer."""
    await service.seen(db, user.id, body.spaces)
    return Response(status_code=204)


@router.get("/for-you", response_model=list[SpaceOut])
async def for_you(db: Session, user: CurrentUser) -> list[SpaceOut]:
    """Spaces you're not in yet: the ones about your interests first, then the liveliest."""
    return await service.for_you(db, user.id, staff=user.acts_as_staff)


@router.get("/search", response_model=list[SpaceOut])
async def search(
    db: Session, user: CurrentUser, q: str = Query("", max_length=60)
) -> list[SpaceOut]:
    """Spaces by name or description, including the ones you're in."""
    return await service.search(db, user.id, q, staff=user.acts_as_staff)


@router.get("/{slug}", response_model=SpaceOut)
async def one(slug: str, db: Session, user: CurrentUser) -> SpaceOut:
    """One space, whether you are in it or not (the page you land on from its link)."""
    return await service.one(db, user.id, slug, staff=user.acts_as_staff)


@router.get("/{slug}/friends", response_model=list[PersonOut])
async def friends(slug: str, db: Session, user: CurrentUser) -> list[PersonOut]:
    """Your friends in it who let their friends see it: all of them, by name."""
    return await service.friends(db, user.id, slug, staff=user.acts_as_staff)


@router.post("/{slug}/join", response_model=JoinOut)
async def join(slug: str, db: Session, user: CurrentUser, body: JoinIn | None = None) -> JoinOut:
    """A space with house rules needs agree_rules."""
    await service.join(
        db,
        user.id,
        slug,
        body.agree_rules if body else False,
        body.via if body else None,
        body.shown if body else False,
    )
    return JoinOut()


@router.post("/{slug}/ask", status_code=204)
async def ask(slug: str, body: AskIn, db: Session, user: ConfirmedUser, redis: Cache) -> Response:
    """Ask to join a private space. `ask_later`, `rules_unagreed`, `not_private`."""
    await ratelimit.enforce(redis, f"rl:space-ask:{user.id}", 30, 86_400)
    await asking.ask(db, user, await service.get_open(db, slug), body)
    return Response(status_code=204)


@router.delete("/{slug}/ask", status_code=204)
async def take_back(slug: str, db: Session, user: CurrentUser) -> Response:
    await asking.forget(db, await service.get_open(db, slug), user.id)
    await db.commit()
    return Response(status_code=204)


@router.post("/{slug}/asks", status_code=204)
async def answer_asks(slug: str, body: AnswerAsksIn, db: Session, user: CurrentUser) -> Response:
    """Its starter or a keeper lets people in, or says not now."""
    space = await service.get_open(db, slug)
    if user.id not in await asking.keeper_ids(db, space):
        raise AppError("not_yours", "Only the people who look after this space can answer.", 403)
    await asking.answer(db, space, body.people, body.yes)
    return Response(status_code=204)


@router.put("/{slug}/shown", status_code=204)
async def show(slug: str, body: ShownIn, db: Session, user: CurrentUser) -> Response:
    """Let your friends see you're in this space, or not."""
    await service.show(db, user.id, slug, body.on)
    return Response(status_code=204)


@router.post("/{slug}/send-again", status_code=204)
async def send_again(
    slug: str, db: Session, user: ConfirmedUser, tasks: BackgroundTasks, mailer: Mailing
) -> Response:
    """The team said no, its starter changed it: have another look. `not_yours`, `already_sent`."""
    _post(tasks, mailer, [*await approving.send_again(db, user, slug)])
    return Response(status_code=204)


@router.get("/{slug}/invites", response_model=list[PersonOut])
async def could_invite(slug: str, db: Session, user: CurrentUser) -> list[PersonOut]:
    """Friends you could invite to a space you're in: the ones not in it yet."""
    return await invites.could(db, user, slug)


@router.post("/{slug}/invites", status_code=204)
async def invite(
    slug: str, body: InviteIn, db: Session, user: ConfirmedUser, redis: Cache
) -> Response:
    """Invite friends to a space you're in. The answer is the same whoever it reached."""
    await ratelimit.enforce(redis, f"rl:invites:{user.id}", 20, 86_400)
    await invites.invite(db, user, slug, set(body.to))
    return Response(status_code=204)


@router.patch("/{slug}", status_code=204)
async def update_space(slug: str, body: UpdateSpaceIn, db: Session, user: CurrentUser) -> Response:
    """Its starter, a keeper or the team changes the name, about, look, photos or house rules."""
    space = await get_by_slug(db, slug)
    if await teamlog.only_as_team(db, user, space):
        teamlog.note(db, user, "changed a space", place=space.title)
    await service.update(db, user.id, slug, body, staff=user.acts_as_staff)
    return Response(status_code=204)


@router.delete("/{slug}", status_code=204)
async def delete_space(slug: str, db: Session, user: CurrentUser) -> Response:
    """The starter deletes it before it opens; the team can delete any space."""
    space = await get_by_slug(db, slug)
    if await teamlog.only_as_team(db, user, space) or (
        user.acts_as_staff and space.status == "open"
    ):
        teamlog.note(db, user, f"deleted the space {teamlog.named(space.title)}")
    await service.remove(db, user.id, slug, staff=user.acts_as_staff)
    return Response(status_code=204)


@router.post("/{slug}/leave", status_code=204)
async def leave(slug: str, db: Session, user: CurrentUser) -> Response:
    await rooms.tell_left(user.id, slug, await service.leave(db, user.id, slug))
    return Response(status_code=204)


@router.get("/{slug}/could-keep", response_model=list[PersonOut])
async def could_keep(
    slug: str, db: Session, user: CurrentUser, q: str = Query("", max_length=60)
) -> list[PersonOut]:
    """While typing: people in the space who could look after it too. `not_yours`."""
    return await service.could_keep(db, user.id, slug, q, staff=user.acts_as_staff)


@router.post("/{slug}/keepers", status_code=204)
async def share_keeping(slug: str, body: KeeperIn, db: Session, user: CurrentUser) -> Response:
    """Those who look after a space can ask another member to look after it too. `not_member`, `not_yours`."""
    space = await get_by_slug(db, slug)
    if await teamlog.only_as_team(db, user, space):
        await service.note_keeper(db, user, space, body.handle, on=True)
    await service.share_keeping(db, user.id, slug, body.handle, staff=user.acts_as_staff)
    return Response(status_code=204)


@router.delete("/{slug}/keepers/{handle}", status_code=204)
async def stop_keeping(slug: str, handle: str, db: Session, user: CurrentUser) -> Response:
    """Step down, or take another keeper off. `starter_keeper`, `not_yours`."""
    space = await get_by_slug(db, slug)
    if await teamlog.only_as_team(db, user, space):
        await service.note_keeper(db, user, space, handle, on=False)
    await service.stop_keeping(db, user.id, slug, handle, staff=user.acts_as_staff)
    return Response(status_code=204)


admin = APIRouter(prefix="/v1/admin", tags=["admin"])


@admin.get("/spaces", response_model=list[AdminSpaceOut])
async def admin_spaces(db: Session, user: StaffUser) -> list[AdminSpaceOut]:
    """The team: every space, open or not, with its numbers and keepers."""
    return await service.admin_list(db, user.id)


@admin.get("/approving", response_model=ApprovingIO)
async def approving_now(db: Session, _: StaffUser) -> ApprovingIO:
    """Do new spaces wait for the team?"""
    return ApprovingIO(on=await approving.is_on(db))


@admin.put("/approving", response_model=ApprovingIO)
async def switch_approving(body: ApprovingIO, db: Session, user: StaffUser) -> ApprovingIO:
    await approving.switch(db, user, body.on)
    return body


@admin.post("/spaces/{slug}/approve", status_code=204)
async def approve(
    slug: str, db: Session, user: StaffUser, tasks: BackgroundTasks, mailer: Mailing
) -> Response:
    """It opens, and its starter hears. `already_open`."""
    _post(tasks, mailer, [await approving.approve(db, user, slug)])
    return Response(status_code=204)


@admin.post("/spaces/{slug}/say-no", status_code=204)
async def say_no(
    slug: str,
    body: SayNoIn,
    db: Session,
    user: StaffUser,
    tasks: BackgroundTasks,
    mailer: Mailing,
) -> Response:
    """Its starter sees why, and can change it and send it again. `already_open`."""
    _post(tasks, mailer, [await approving.say_no(db, user, slug, body.reason, body.words)])
    return Response(status_code=204)


@admin.post("/spaces/{slug}/name/{answer}", status_code=204)
async def answer_name(
    slug: str, answer: Literal["approve", "say-no"], body: NameIn, db: Session, user: StaffUser
) -> Response:
    """A new name for an open space. Whoever asked hears. `name_changed`, `title_taken`."""
    await approving.answer_name(db, user, slug, answer == "approve", body.name)
    return Response(status_code=204)


@admin.post("/spaces/{slug}/keepers", status_code=204)
async def add_keeper(slug: str, body: KeeperIn, db: Session, user: StaffUser) -> Response:
    """Put someone in charge of a space, by their handle."""
    await service.note_keeper(db, user, await get_by_slug(db, slug), body.handle, on=True)
    await service.add_keeper(db, user.id, slug, body.handle)
    return Response(status_code=204)


@admin.delete("/spaces/{slug}/keepers/{handle}", status_code=204)
async def remove_keeper(slug: str, handle: str, db: Session, user: StaffUser) -> Response:
    await service.note_keeper(db, user, await get_by_slug(db, slug), handle, on=False)
    await service.remove_keeper(db, slug, handle)
    return Response(status_code=204)
