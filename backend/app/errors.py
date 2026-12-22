"""One error shape for the whole API: {"error": {"code", "message", "details"}} (spec 4 and 18.3)."""

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class AppError(Exception):
    """Raise this from services and routes. `code` is stable; clients key off it, not the message."""

    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = 400,
        details: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}
        self.headers = headers


def unauthenticated(message: str = "Please sign in again.") -> AppError:
    return AppError("unauthenticated", message, 401, headers={"WWW-Authenticate": "Bearer"})


def forbidden(message: str = "That is not available to you.") -> AppError:
    return AppError("forbidden", message, 403)


def not_found(message: str = "We could not find that.") -> AppError:
    return AppError("not_found", message, 404)


def conflict(code: str, message: str) -> AppError:
    return AppError(code, message, 409)


def rate_limited(retry_after: int) -> AppError:
    return AppError(
        "rate_limited",
        "That is a lot at once. Please wait a little and try again.",
        429,
        details={"retry_after": retry_after},
        headers={"Retry-After": str(retry_after)},
    )


def _body(code: str, message: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"error": {"code": code, "message": message, "details": details or {}}}


def server_error_response() -> JSONResponse:
    return JSONResponse(_body("server_error", "Something went wrong. Please try again."), 500)


_STATUS_CODES = {
    401: "unauthenticated",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    429: "rate_limited",
}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(_body(exc.code, exc.message, exc.details), exc.status_code, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields = [
            {
                "field": ".".join(str(p) for p in e["loc"] if p != "body"),
                "message": str(e["msg"]).removeprefix("Value error, "),
            }
            for e in exc.errors()
        ]
        return JSONResponse(
            _body("validation_error", "Some of that needs another look.", {"fields": fields}), 422
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _STATUS_CODES.get(exc.status_code, "error")
        return JSONResponse(
            _body(code, str(exc.detail)), exc.status_code, getattr(exc, "headers", None)
        )
