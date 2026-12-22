"""Catching what breaks on the server.

Everything that breaks already ends up in the log as an error. This listens to the log, counts what it hears in
memory, and writes the counts to the database every few seconds, so a storm of errors is one row and one write.

What is kept is only what helps fix it: the kind of error, where in our code, and which address of the API (never
the ids in it). Error messages can quote what someone wrote or their email, so only the kinds that never do are
kept in words.
"""

import hashlib
import logging
import re
import threading
import traceback
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import httpx
from botocore.exceptions import BotoCoreError, ClientError
from redis.exceptions import RedisError
from sqlalchemy.exc import DBAPIError
from starlette.requests import ClientDisconnect
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.errors import AppError, server_error_response
from app.modules.problems import words

log = logging.getLogger("niamind.api")
OURS = ("app", "niamind", "asyncio")
KINDS_MAX = 200  # different problems held in memory between two writes
DETAIL_MAX = 4000

_EMAIL = re.compile(r"[^\s<>'\"(),;:]+@[^\s<>'\"(),;:]+")
_ID = re.compile(r"\b[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\b", re.I)
# their messages are about the machinery (an address, a missing name), never about what someone wrote
_SAFE = (
    OSError,
    ImportError,
    AttributeError,
    NameError,
    TypeError,
    BotoCoreError,
    ClientError,
    RedisError,
    httpx.HTTPError,
)


def clean(text: str) -> str:
    return _ID.sub("…", _EMAIL.sub("…", text))


@dataclass
class Seen:
    print: str
    source: str
    title: str
    place: str
    detail: str
    times: int = 1
    first: datetime = field(default_factory=lambda: datetime.now(UTC))
    last: datetime = field(default_factory=lambda: datetime.now(UTC))


def fingerprint(*parts: str) -> str:
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()[:32]


def _said(exc: BaseException) -> str:
    """The kind of error, and its message when that can't hold anything of anyone's."""
    if isinstance(exc, DBAPIError):
        kind = type(exc.orig).__name__ if exc.orig else type(exc).__name__
        cause = getattr(exc.orig, "__cause__", None)
        kind = type(cause).__name__ if cause else kind
        if "Data" in kind or "Invalid" in kind or "Encod" in kind:
            return kind  # these quote the value
        first = str(cause or exc.orig or "").split("\n")[0]
        return f"{kind}: {clean(first)[:300]}"
    kind = f"{type(exc).__module__}.{type(exc).__name__}".removeprefix("builtins.")
    if isinstance(exc, _SAFE):
        return f"{kind}: {clean(str(exc))[:300]}"
    return kind


def _steps(exc: BaseException) -> tuple[list[str], str]:
    """Where it happened: our own lines, and the very last one. And the function to tell problems apart by."""
    frames = traceback.extract_tb(exc.__traceback__)

    def short(f: traceback.FrameSummary) -> str:
        path = f.filename.replace("\\", "/")
        at = path.rfind("/site-packages/")
        path = path[at + 15 :] if at >= 0 else "app/" + path.rsplit("/app/", 1)[-1]
        return f"{path}:{f.lineno} {f.name}"

    ours = [f for f in frames if "/app/" in f.filename and "/site-packages/" not in f.filename]
    lines = [short(f) for f in ours[-8:]]
    if frames and (not ours or frames[-1] is not ours[-1]):
        lines.append(short(frames[-1]))
    last = ours[-1] if ours else (frames[-1] if frames else None)
    return lines, f"{last.filename.rsplit('/', 1)[-1]} {last.name}" if last else ""


class Catcher(logging.Handler):
    def __init__(self) -> None:
        super().__init__(logging.ERROR)
        self._seen: dict[str, Seen] = {}
        self._gate = threading.Lock()

    def emit(self, record: logging.LogRecord) -> None:
        if record.name.split(".")[0] not in OURS:
            return
        try:
            seen = self._read(record)
        except Exception:  # noqa: BLE001 - noticing a problem must never cause one
            return
        if seen is not None:
            self.add(seen)

    def _read(self, record: logging.LogRecord) -> Seen | None:
        exc = record.exc_info[1] if record.exc_info else None
        if isinstance(exc, AppError | ClientDisconnect):
            return None  # an answer we meant to give, or someone who left before it came
        line = str(record.msg)  # as written in the code: the values in it stay out
        request = str(getattr(record, "request", ""))
        known = words.of_line(line)
        if request:
            title, place = words.of_request(request), ""
        else:
            title, place = known or ("Something failed on the server", "")
        where = ""
        detail = [request or line]
        if exc is not None:
            steps, where = _steps(exc)
            detail += [_said(exc), *steps]
        # Redis going away breaks many things at once: that's one problem
        parts = (
            (title,)
            if "Redis" in title
            else (title, request, type(exc).__name__ if exc else "", where)
        )
        return Seen(
            fingerprint("server", *parts), "server", title, place, "\n".join(detail)[:DETAIL_MAX]
        )

    def add(self, s: Seen) -> None:
        with self._gate:
            old = self._seen.get(s.print)
            if old is None:
                if len(self._seen) < KINDS_MAX:
                    self._seen[s.print] = s
                return
            old.times += s.times
            old.first, old.last = min(old.first, s.first), max(old.last, s.last)
            old.detail, old.place = s.detail, s.place

    def take(self) -> list[Seen]:
        with self._gate:
            out = list(self._seen.values())
            self._seen = {}
        return out


catcher = Catcher()


def listen() -> None:
    root = logging.getLogger()
    if catcher not in root.handlers:
        root.addHandler(catcher)


class Unexpected:
    """Closest to the app itself: anything nobody expected is logged with what was being asked for, and the
    person gets a plain answer the app understands."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = False

        async def watch(message: Message) -> None:
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        try:
            await self.app(scope, receive, watch)
        except Exception as exc:
            if isinstance(exc, ClientDisconnect):
                return
            route: Any = scope.get("route")
            asked = f"{scope['method']} {getattr(route, 'path', '(unknown)')}"
            log.exception("%s failed", asked, extra={"request": asked})
            if not started:
                await server_error_response()(scope, receive, send)
