import uuid
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, Query, Response, status

from app.config import get_settings
from app.mailer import Mailer, get_mailer, send_quietly
from app.modules.accounts import cookies, devices, oauth_service, service
from app.modules.accounts.avatar import resolve as resolve_face
from app.modules.accounts.deps import Client, CurrentUser, Session
from app.modules.accounts.models import User
from app.modules.accounts.schemas import (
    AuthOut,
    ChangePasswordIn,
    CodeNextOut,
    CorrectEmailIn,
    EndSessionsIn,
    ForgotIn,
    HandleCheckOut,
    IdentitiesOut,
    IdentityOut,
    LoginIn,
    MessageOut,
    ProfileOut,
    ProfilePatch,
    ResetIn,
    SessionOut,
    SignupIn,
    UserOut,
    VerifyEmailIn,
)
from app.modules.accounts.two_step import TICKET_SECONDS
from app.redis import Cache
from app.security import passwords, ratelimit

MailerDep = Annotated[Mailer, Depends(get_mailer)]

auth = APIRouter(prefix="/v1/auth", tags=["auth"])
me = APIRouter(prefix="/v1", tags=["me"])


def user_out(user: User) -> UserOut:
    p = user.profile
    return UserOut(
        id=user.id,
        email=user.email,
        email_verified=user.email_verified_at is not None,
        handle=user.handle,
        display_name=user.display_name,
        timezone=user.timezone,
        is_staff=user.is_staff,
        profile=ProfileOut(
            bio=p.bio,
            about=p.about,
            link=p.link,
            avatar_drawn=p.avatar_drawn,
            avatar=resolve_face(user.id, p.avatar_drawn).model_copy(
                update={"ours": passwords.is_ours(user.handle)}
            ),
            posts_shareable=p.posts_shareable,
        ),
    )


def _auth_out(sess: service.Session_, response: Response) -> AuthOut:
    cookies.set_refresh_cookie(response, sess.refresh_token)
    cookies.set_device_cookie(response, sess.device)
    return AuthOut(
        access_token=sess.access_token, expires_in=sess.expires_in, user=user_out(sess.user)
    )


def _clear_cookie(response: Response) -> None:
    cookies.clear_refresh_cookie(response)


RefreshCookie = Annotated[str | None, Cookie(alias=get_settings().refresh_cookie_name)]


# ------------------------------------------------------------------ auth


@auth.post("/signup", response_model=AuthOut, status_code=status.HTTP_201_CREATED)
async def signup(
    body: SignupIn,
    response: Response,
    db: Session,
    redis: Cache,
    client: Client,
    tasks: BackgroundTasks,
    mailer: MailerDep,
) -> AuthOut:
    sess, mail = await service.signup(db, redis, body, client)
    if mail:
        tasks.add_task(send_quietly, mailer, mail)
    return _auth_out(sess, response)


@auth.post("/login", response_model=AuthOut | CodeNextOut)
async def login(
    body: LoginIn,
    response: Response,
    db: Session,
    redis: Cache,
    client: Client,
    tasks: BackgroundTasks,
    mailer: MailerDep,
) -> AuthOut | CodeNextOut:
    sess = await service.login(db, redis, body.email, body.password, client, keep=body.keep)
    if isinstance(sess, service.CodeNext):
        cookies.set_sign_in_cookie(
            response, cookies.TICKET_COOKIE, sess.ticket, max_age=TICKET_SECONDS
        )
        return CodeNextOut()
    if sess.mail:
        tasks.add_task(send_quietly, mailer, sess.mail)
    return _auth_out(sess, response)


@auth.post("/refresh", response_model=AuthOut)
async def refresh(
    response: Response, db: Session, client: Client, token: RefreshCookie = None
) -> AuthOut:
    try:
        sess = await service.refresh(db, token, client)
    except Exception:
        _clear_cookie(response)  # a dead cookie should not keep being sent
        raise
    return _auth_out(sess, response)


@auth.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(response: Response, db: Session, token: RefreshCookie = None) -> None:
    await service.logout(db, token)
    _clear_cookie(response)


@auth.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
async def logout_all(response: Response, db: Session, user: CurrentUser) -> None:
    await service.logout_everywhere(db, user)
    _clear_cookie(response)


@auth.get("/sessions", response_model=list[SessionOut])
async def sessions(db: Session, user: CurrentUser, token: RefreshCookie = None) -> list[SessionOut]:
    """Where you're signed in: one per phone or browser, this one first."""
    out = []
    for t, here in await service.sessions(db, user, token):
        name, kind = devices.describe(t.user_agent)
        out.append(
            SessionOut(id=t.family_id, name=name, kind=kind, last_at=t.created_at, here=here)
        )
    return out


@auth.post("/sessions/end-others", status_code=status.HTTP_204_NO_CONTENT)
async def end_other_sessions(db: Session, user: CurrentUser, token: RefreshCookie = None) -> None:
    await service.end_sessions(db, user, token, None)


@auth.post("/sessions/end", status_code=status.HTTP_204_NO_CONTENT)
async def end_some_sessions(
    body: EndSessionsIn, db: Session, user: CurrentUser, token: RefreshCookie = None
) -> None:
    """One phone can be on the list more than once (Safari, its Home Screen app, a private tab): all together."""
    await service.end_sessions(db, user, token, body.ids)


@auth.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def end_session(
    session_id: uuid.UUID, db: Session, user: CurrentUser, token: RefreshCookie = None
) -> None:
    await service.end_sessions(db, user, token, [session_id])


@auth.post("/password/change", response_model=AuthOut)
async def change_password(
    body: ChangePasswordIn,
    response: Response,
    db: Session,
    user: CurrentUser,
    client: Client,
    redis: Cache,
    tasks: BackgroundTasks,
    mailer: MailerDep,
) -> AuthOut:
    sess, mail = await service.change_password(
        db, user, body.current_password, body.new_password, client, redis
    )
    tasks.add_task(send_quietly, mailer, mail)  # "your password was changed": the alarm for a thief
    return _auth_out(sess, response)


@auth.post("/password/forgot", response_model=MessageOut, status_code=status.HTTP_202_ACCEPTED)
async def forgot_password(
    body: ForgotIn,
    db: Session,
    redis: Cache,
    client: Client,
    tasks: BackgroundTasks,
    mailer: MailerDep,
) -> MessageOut:
    mail = await service.forgot_password(db, redis, body.email, client)
    if mail:
        tasks.add_task(send_quietly, mailer, mail)
    return MessageOut(message="If that email has an account, a code is on its way.")


@auth.post("/password/reset", status_code=status.HTTP_204_NO_CONTENT)
async def reset_password(
    body: ResetIn,
    response: Response,
    db: Session,
    client: Client,
    tasks: BackgroundTasks,
    mailer: MailerDep,
) -> None:
    mail, device = await service.reset_password(
        db, body.email, body.code, body.new_password, client
    )
    cookies.set_device_cookie(response, device)
    tasks.add_task(send_quietly, mailer, mail)


@auth.post("/email/send-code", response_model=MessageOut, status_code=status.HTTP_202_ACCEPTED)
async def send_email_code(
    db: Session,
    redis: Cache,
    user: CurrentUser,
    tasks: BackgroundTasks,
    mailer: MailerDep,
    if_needed: bool = False,
) -> MessageOut:
    mail = await service.request_email_code(db, redis, user, if_needed=if_needed)
    if mail:
        tasks.add_task(send_quietly, mailer, mail)
    return MessageOut(message="A code is on its way.")


@auth.post("/email/correct", response_model=UserOut)
async def correct_email(
    body: CorrectEmailIn,
    db: Session,
    redis: Cache,
    user: CurrentUser,
    tasks: BackgroundTasks,
    mailer: MailerDep,
) -> UserOut:
    """A mistyped address, before it's confirmed. `email_taken`, `already_confirmed`."""
    mail = await service.correct_email(db, redis, user, body.email)
    tasks.add_task(send_quietly, mailer, mail)
    return user_out(user)


@auth.post("/email/verify", response_model=UserOut)
async def verify_email(body: VerifyEmailIn, db: Session, user: CurrentUser) -> UserOut:
    return user_out(await service.verify_email(db, user, body.code))


# ------------------------------------------------------------------ me


@me.get("/me", response_model=UserOut)
async def get_me(user: CurrentUser) -> UserOut:
    return user_out(user)


@me.patch("/me/profile", response_model=UserOut)
async def patch_profile(body: ProfilePatch, db: Session, user: CurrentUser) -> UserOut:
    return user_out(await service.update_profile(db, user, body))


@me.get("/handles/check", response_model=HandleCheckOut)
async def check_handle(
    db: Session, redis: Cache, client: Client, h: Annotated[str, Query(min_length=1, max_length=40)]
) -> HandleCheckOut:
    await ratelimit.enforce(redis, f"rl:handle:{client.ip}", 300, 60)
    handle = h.strip().lower()
    problem = await service.handle_problem(db, handle)
    return HandleCheckOut(handle=handle, available=problem is None, reason=problem)


@me.get("/me/identities", response_model=IdentitiesOut)
async def my_identities(db: Session, user: CurrentUser) -> IdentitiesOut:
    rows = await oauth_service.list_identities(db, user)
    return IdentitiesOut(
        has_password=user.password_hash is not None,
        identities=[IdentityOut(provider=r.provider, email=r.email) for r in rows],
    )


@me.delete("/me/identities/{provider}", status_code=status.HTTP_204_NO_CONTENT)
async def unlink_identity(provider: str, db: Session, user: CurrentUser) -> None:
    await oauth_service.unlink(db, user, provider)
