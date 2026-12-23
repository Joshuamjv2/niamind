import logging
from typing import Annotated
from urllib.parse import parse_qs, urlencode

import httpx
from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from redis.asyncio import Redis

from app.config import get_settings
from app.errors import not_found
from app.http import get_http
from app.mailer import Mailer, get_mailer, send_quietly
from app.modules.accounts import cookies, oauth_service
from app.modules.accounts.deps import Client, CurrentUser, Session
from app.modules.accounts.router import _auth_out
from app.modules.accounts.schemas import (
    AuthOut,
    LinkStartOut,
    OAuthCompleteIn,
    PendingOut,
    ProviderOut,
)
from app.modules.accounts.two_step import TICKET_SECONDS
from app.redis import get_redis
from app.security import oidc, ratelimit

log = logging.getLogger(__name__)

oauth = APIRouter(prefix="/v1/auth/oauth", tags=["oauth"])

Cache = Annotated[Redis, Depends(get_redis)]
Http = Annotated[httpx.AsyncClient, Depends(get_http)]
MailerDep = Annotated[Mailer, Depends(get_mailer)]
StateCookie = Annotated[str | None, Cookie(alias=cookies.OAUTH_STATE_COOKIE)]
PendingCookie = Annotated[str | None, Cookie(alias=cookies.OAUTH_PENDING_COOKIE)]


def _provider(provider_id: str) -> oidc.Provider:
    p = oidc.get_provider(provider_id)
    if p is None:
        raise not_found("That way of signing in is not available.")
    return p


def _samesite(p: oidc.Provider) -> cookies.SameSite:
    # Apple returns with a cross-site POST, which a "lax" cookie would not travel with
    return "none" if p.form_post else "lax"


def _to_frontend(status_: str, **extra: str | None) -> RedirectResponse:
    """Send the browser back to the web app. Only a status and a path ever go in the URL, never a token."""
    params = {"status": status_, **{k: v for k, v in extra.items() if v}}
    base = get_settings().frontend_url.rstrip("/")
    return RedirectResponse(f"{base}/auth/callback?{urlencode(params)}", status_code=303)


@oauth.get("/providers", response_model=list[ProviderOut])
async def providers() -> list[ProviderOut]:
    """Which buttons to show."""
    return [ProviderOut(id=p.id, name=p.name) for p in oidc.enabled_providers()]


@oauth.get("/{provider_id}/start")
async def start(
    provider_id: str,
    redis: Cache,
    client: Client,
    return_to: Annotated[str | None, Query(max_length=200)] = None,
) -> RedirectResponse:
    """The "Continue with Google" button points here. Used for both signing in and signing up."""
    p = _provider(provider_id)
    await ratelimit.enforce(redis, f"rl:oauth-start:{client.ip}", 120, 60)
    url, state = await oauth_service.start(redis, p, return_to=return_to)
    response = RedirectResponse(url, status_code=303)
    cookies.set_oauth_cookie(
        response,
        cookies.OAUTH_STATE_COOKIE,
        state,
        max_age=get_settings().oauth_state_ttl_seconds,
        samesite=_samesite(p),
    )
    return response


@oauth.post("/{provider_id}/link", response_model=LinkStartOut)
async def link_start(
    provider_id: str,
    response: Response,
    redis: Cache,
    user: CurrentUser,
    return_to: Annotated[str | None, Query(max_length=200)] = None,
) -> LinkStartOut:
    """From Settings, while signed in: returns the address to send the browser to."""
    p = _provider(provider_id)
    url, state = await oauth_service.start(
        redis, p, mode="link", user_id=str(user.id), return_to=return_to
    )
    cookies.set_oauth_cookie(
        response,
        cookies.OAUTH_STATE_COOKIE,
        state,
        max_age=get_settings().oauth_state_ttl_seconds,
        samesite=_samesite(p),
    )
    return LinkStartOut(url=url)


async def _callback(
    request: Request,
    provider_id: str,
    db: Session,
    redis: Redis,
    http: httpx.AsyncClient,
    client: Client,
    tasks: BackgroundTasks,
    mailer: Mailer,
    browser_state: str | None,
) -> RedirectResponse:
    p = _provider(provider_id)
    if request.method == "POST":  # Apple: application/x-www-form-urlencoded
        form = parse_qs((await request.body()).decode(), keep_blank_values=True)
        params = {k: v[0] for k, v in form.items()}
    else:
        params = dict(request.query_params)

    try:
        result = await oauth_service.handle_callback(
            db,
            redis,
            http,
            p,
            client,
            state=params.get("state"),
            code=params.get("code"),
            provider_error=params.get("error"),
            browser_state=browser_state,
        )
    except oidc.OidcError as exc:
        log.warning("oauth %s failed: %s (%s)", provider_id, exc.code, exc.detail)
        response = _to_frontend("error", code=exc.code)
        cookies.clear_oauth_cookie(response, cookies.OAUTH_STATE_COOKIE, samesite=_samesite(p))
        return response
    except Exception:
        # includes AppError (e.g. a suspended account): the person sees a plain failure, never a stack trace
        log.exception("oauth %s callback crashed", provider_id)
        response = _to_frontend("error", code="oauth_failed")
        cookies.clear_oauth_cookie(response, cookies.OAUTH_STATE_COOKIE, samesite=_samesite(p))
        return response

    response = _to_frontend(result.outcome.value, return_to=result.return_to)
    cookies.clear_oauth_cookie(response, cookies.OAUTH_STATE_COOKIE, samesite=_samesite(p))
    if result.session:
        cookies.set_refresh_cookie(response, result.session.refresh_token)
        cookies.set_device_cookie(response, result.session.device)
        if result.session.mail and not result.mail:  # "Google was added" already says it
            tasks.add_task(send_quietly, mailer, result.session.mail)
    if result.code_ticket:
        cookies.set_sign_in_cookie(
            response, cookies.TICKET_COOKIE, result.code_ticket, max_age=TICKET_SECONDS
        )
    if result.pending_ticket:
        cookies.set_oauth_cookie(
            response,
            cookies.OAUTH_PENDING_COOKIE,
            result.pending_ticket,
            max_age=get_settings().oauth_pending_ttl_seconds,
        )
    if result.mail:
        tasks.add_task(send_quietly, mailer, result.mail)
    return response


@oauth.get("/{provider_id}/callback")
async def callback_get(
    request: Request,
    provider_id: str,
    db: Session,
    redis: Cache,
    http: Http,
    client: Client,
    tasks: BackgroundTasks,
    mailer: MailerDep,
    browser_state: StateCookie = None,
) -> RedirectResponse:
    return await _callback(
        request, provider_id, db, redis, http, client, tasks, mailer, browser_state
    )


@oauth.post("/{provider_id}/callback")
async def callback_post(
    request: Request,
    provider_id: str,
    db: Session,
    redis: Cache,
    http: Http,
    client: Client,
    tasks: BackgroundTasks,
    mailer: MailerDep,
    browser_state: StateCookie = None,
) -> RedirectResponse:
    return await _callback(
        request, provider_id, db, redis, http, client, tasks, mailer, browser_state
    )


@oauth.get("/pending", response_model=PendingOut)
async def pending(redis: Cache, ticket: PendingCookie = None) -> PendingOut:
    """After coming back from Google as a new person: what we know, to prefill the 'finish' form."""
    data = await oauth_service.read_pending(redis, ticket)
    return PendingOut(provider=data["provider"], email=data["email"])


@oauth.post("/complete", response_model=AuthOut, status_code=status.HTTP_201_CREATED)
async def complete(
    body: OAuthCompleteIn,
    response: Response,
    db: Session,
    redis: Cache,
    client: Client,
    ticket: PendingCookie = None,
) -> AuthOut:
    """The 'finish' form: handle, 18+, terms. Creates the account and signs them in."""
    sess = await oauth_service.complete_signup(db, redis, ticket, body, client)
    cookies.clear_oauth_cookie(response, cookies.OAUTH_PENDING_COOKIE)
    return _auth_out(sess, response)
