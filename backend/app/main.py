import asyncio
import contextlib
import logging
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app import live
from app.config import get_settings
from app.db import engine
from app.errors import install_error_handlers
from app.http import close_http
from app.modules.accounts.oauth_router import oauth
from app.modules.accounts.router import auth, me
from app.modules.accounts.team import team
from app.modules.accounts.two_step_router import router as two_step
from app.modules.album.router import router as album
from app.modules.circle.links import router as letter_links
from app.modules.circle.router import router as circle
from app.modules.dev.router import router as dev
from app.modules.emojis.router import router as emojis
from app.modules.health.router import router as health
from app.modules.journal.router import router as journal
from app.modules.limits.router import router as limits
from app.modules.media.router import local as media_local
from app.modules.media.router import public_files as media_public_files
from app.modules.media.router import router as media
from app.modules.pages.router import router as pages
from app.modules.posts.router import router as posts
from app.modules.problems import catch
from app.modules.problems import service as problems
from app.modules.problems.router import admin as problems_admin
from app.modules.problems.router import router as crashes
from app.modules.push.router import router as push
from app.modules.rooms.router import admin as team_rooms
from app.modules.rooms.router import mine as my_room
from app.modules.rooms.router import router as rooms
from app.modules.safety.leaving import router as leaving
from app.modules.safety.removal import people_admin
from app.modules.safety.removals import router as removals
from app.modules.safety.router import admin as safety_admin
from app.modules.safety.router import router as safety
from app.modules.spaces.router import admin as space_admin
from app.modules.spaces.router import router as spaces
from app.modules.teamlog.router import router as team_log
from app.modules.topics.router import router as topics
from app.modules.updates.router import router as updates
from app.modules.voice.router import router as voice
from app.redis import close_redis
from app.security.api_limit import Limited


async def write_down_problems() -> None:
    while True:
        await asyncio.sleep(10)
        await problems.flush()


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    catch.listen()
    writer = asyncio.create_task(write_down_problems())
    yield
    writer.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await writer
    await problems.flush()
    await live.hub.close()
    await close_http()
    await close_redis()
    await engine.dispose()


def create_app() -> FastAPI:
    s = get_settings()
    logging.basicConfig(level=s.log_level, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    app = FastAPI(
        title=s.app_name,
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs" if s.docs_enabled else None,
        redoc_url=None,
        openapi_url="/openapi.json" if s.docs_enabled else None,
    )
    install_error_handlers(app)
    app.add_middleware(
        catch.Unexpected
    )  # first added, so closest to the app: CORS still answers for it
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origins,
        allow_credentials=True,  # the refresh cookie
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Journal-Key"],
        max_age=7200,  # browsers keep the go-ahead for two hours at most; asking costs a round trip
    )

    @app.middleware("http")
    async def request_basics(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        response = await call_next(request)
        response.headers.setdefault(
            "X-Request-ID", request.headers.get("x-request-id") or uuid.uuid4().hex
        )
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        if request.url.path.startswith("/v1"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    app.include_router(health)
    app.include_router(live.router)  # the app's live connection (WebSocket)
    app.include_router(auth, dependencies=Limited)
    app.include_router(oauth, dependencies=Limited)
    app.include_router(two_step, dependencies=Limited)
    app.include_router(me, dependencies=Limited)
    app.include_router(topics, dependencies=Limited)
    app.include_router(spaces, dependencies=Limited)
    app.include_router(space_admin, dependencies=Limited)
    app.include_router(team, dependencies=Limited)
    app.include_router(limits, dependencies=Limited)
    app.include_router(crashes, dependencies=Limited)
    app.include_router(problems_admin, dependencies=Limited)
    app.include_router(team_log, dependencies=Limited)
    app.include_router(posts, dependencies=Limited)
    app.include_router(rooms, dependencies=Limited)
    app.include_router(team_rooms, dependencies=Limited)
    app.include_router(my_room, dependencies=Limited)
    app.include_router(safety, dependencies=Limited)
    app.include_router(leaving, dependencies=Limited)
    app.include_router(safety_admin, dependencies=Limited)
    app.include_router(people_admin, dependencies=Limited)
    app.include_router(journal, dependencies=Limited)
    app.include_router(push, dependencies=Limited)
    app.include_router(updates, dependencies=Limited)
    app.include_router(removals, dependencies=Limited)
    app.include_router(circle, dependencies=Limited)
    app.include_router(letter_links, dependencies=Limited)
    app.include_router(album, dependencies=Limited)
    app.include_router(voice, dependencies=Limited)
    app.include_router(emojis, dependencies=Limited)
    # each space's public page: read-only and cached by the website, and every visit arrives through the
    # website's servers, so a per-address limit would count all visitors as one
    app.include_router(pages)
    app.include_router(dev, dependencies=Limited)
    app.include_router(media_local, dependencies=Limited)  # specific path first: /local-upload
    app.include_router(media, dependencies=Limited)
    if s.media_storage == "local":
        app.include_router(media_public_files)  # development stand-in for the CDN
    return app


app = create_app()
