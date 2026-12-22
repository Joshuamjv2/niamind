"""Setting up two-step sign-in, and giving the code. All under /v1/auth, where its cookies are sent."""

from typing import Annotated

import segno
from fastapi import APIRouter, BackgroundTasks, Cookie, Response

from app.mailer import send_quietly
from app.modules.accounts import cookies, service, two_step
from app.modules.accounts.deps import Client, Session, TeamMember
from app.modules.accounts.models import User
from app.modules.accounts.router import MailerDep, RefreshCookie, _auth_out
from app.modules.accounts.schemas import (
    AuthOut,
    BackupCodesOut,
    TwoStepCodeIn,
    TwoStepConfirmOut,
    TwoStepOut,
    TwoStepStartIn,
    TwoStepStartOut,
)
from app.redis import Cache
from app.security import ratelimit, totp

router = APIRouter(prefix="/v1/auth/two-step", tags=["auth"])
Ticket = Annotated[str | None, Cookie(alias=cookies.TICKET_COOKIE)]


async def _trust(db: Session, response: Response, user: User, wanted: bool) -> None:
    if wanted:
        raw = await two_step.trust(db, user.id)
        age = int(two_step.ASK_AGAIN.total_seconds())
        cookies.set_sign_in_cookie(response, cookies.TRUSTED_COOKIE, raw, max_age=age)


@router.get("", response_model=TwoStepOut)
async def status(db: Session, user: TeamMember) -> TwoStepOut:
    return TwoStepOut(
        on=await two_step.is_on(db, user.id),
        open=user.acts_as_staff,
        codes_left=await two_step.codes_left(db, user.id),
    )


@router.post("/start", response_model=TwoStepStartOut)
async def start(
    body: TwoStepStartIn,
    db: Session,
    redis: Cache,
    user: TeamMember,
    tasks: BackgroundTasks,
    mailer: MailerDep,
) -> TwoStepStartOut:
    """A secret for their app. If it's on already (a new phone), a code from the old one or a backup code first."""
    await ratelimit.enforce(redis, f"rl:two-step-start:{user.id}", 20, 3600)
    if await two_step.is_on(db, user.id) and await two_step.check(db, redis, user, body.code or ""):
        left = await two_step.codes_left(db, user.id)
        tasks.add_task(send_quietly, mailer, two_step.backup_used_mail(user, left))
    secret = await two_step.start(db, user)
    uri = totp.setup_uri(secret, user.email)
    rows = ["".join("1" if on else "0" for on in row) for row in segno.make(uri, error="m").matrix]
    return TwoStepStartOut(secret=secret, uri=uri, qr=rows)


@router.post("/confirm", response_model=TwoStepConfirmOut)
async def confirm(
    body: TwoStepCodeIn,
    response: Response,
    db: Session,
    redis: Cache,
    user: TeamMember,
    client: Client,
    tasks: BackgroundTasks,
    mailer: MailerDep,
) -> TwoStepConfirmOut:
    """The first code from the app: it's on. Signed out everywhere else, so every session has given one."""
    await ratelimit.enforce(redis, f"rl:two-step-confirm:{user.id}", 10, 900)
    moved = await two_step.is_on(db, user.id)
    codes = await two_step.confirm(db, user, body.code)
    await service.revoke_all(db, user)
    sess = await service.open_session(db, user, client, two_step_at=two_step._now())
    await db.commit()
    tasks.add_task(send_quietly, mailer, two_step.on_mail(user, moved=moved))
    return TwoStepConfirmOut(auth=_auth_out(sess, response), codes=codes)


@router.post("/codes", response_model=BackupCodesOut)
async def new_codes(
    body: TwoStepCodeIn,
    db: Session,
    redis: Cache,
    user: TeamMember,
    tasks: BackgroundTasks,
    mailer: MailerDep,
) -> BackupCodesOut:
    """Ten new backup codes, for the 6 digits from the app. The old ones stop working."""
    await two_step.check(db, redis, user, body.code, backup_ok=False)
    codes = await two_step.new_codes(db, user)
    tasks.add_task(send_quietly, mailer, two_step.new_codes_mail(user))
    return BackupCodesOut(codes=codes)


async def _open(
    body: TwoStepCodeIn,
    response: Response,
    db: Session,
    redis: Cache,
    user: User,
    client: Client,
    tasks: BackgroundTasks,
    mailer: MailerDep,
) -> AuthOut:
    backup = await two_step.check(db, redis, user, body.code)
    await _trust(db, response, user, body.trust)
    sess = await service.open_session(
        db, user, client, two_step_at=two_step._now(), signing_in=True
    )
    left = await two_step.codes_left(db, user.id)
    await db.commit()
    if backup:
        tasks.add_task(send_quietly, mailer, two_step.backup_used_mail(user, left))
    if sess.mail:
        tasks.add_task(send_quietly, mailer, sess.mail)
    return _auth_out(sess, response)


@router.post("/sign-in", response_model=AuthOut)
async def sign_in(
    body: TwoStepCodeIn,
    response: Response,
    db: Session,
    redis: Cache,
    client: Client,
    tasks: BackgroundTasks,
    mailer: MailerDep,
    ticket: Ticket = None,
) -> AuthOut:
    """After the password (or Google/Apple): the 6 digits, or a backup code."""
    user = await two_step.read_ticket(db, redis, ticket)
    service.check_can_sign_in(user)
    out = await _open(body, response, db, redis, user, client, tasks, mailer)
    await two_step.drop_ticket(redis, ticket)
    cookies.clear_sign_in_cookie(response, cookies.TICKET_COOKIE)
    return out


@router.post("/again", response_model=AuthOut)
async def again(
    body: TwoStepCodeIn,
    response: Response,
    db: Session,
    redis: Cache,
    user: TeamMember,
    client: Client,
    tasks: BackgroundTasks,
    mailer: MailerDep,
    token: RefreshCookie = None,
) -> AuthOut:
    """Signed in, but the last code was over 30 days ago: another one opens the Team page again."""
    out = await _open(body, response, db, redis, user, client, tasks, mailer)
    await service.logout(db, token)  # the session this one replaces
    return out
