from typing import Annotated

from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import APIRouter, Response
from pydantic import AfterValidator, BaseModel, Field

from app.errors import AppError
from app.modules.accounts.deps import CurrentUser, Session
from app.modules.push import service, webpush

router = APIRouter(prefix="/v1/push", tags=["push"])


def _service(v: str) -> str:
    if not webpush.known_service(v):
        raise ValueError("not a notification service we know")
    return v


def _browser_key(v: str) -> str:
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), webpush.unb64(v))
    return v


def _browser_secret(v: str) -> str:
    if len(webpush.unb64(v)) != 16:
        raise ValueError("wrong length")
    return v


Endpoint = Annotated[str, Field(max_length=2000), AfterValidator(_service)]


class PushOut(BaseModel):
    key: str | None  # none: this server doesn't send notifications


class DeviceIn(BaseModel):
    endpoint: Endpoint
    p256dh: Annotated[str, Field(max_length=200), AfterValidator(_browser_key)]
    auth: Annotated[str, Field(max_length=100), AfterValidator(_browser_secret)]
    quiet: bool = True
    hide_names: bool = False


class OffIn(BaseModel):
    endpoint: str = Field(max_length=2000)


@router.get("", response_model=PushOut)
async def about(_: CurrentUser) -> PushOut:
    return PushOut(key=webpush.public_key())


@router.put("/device", status_code=204)
async def on(body: DeviceIn, db: Session, user: CurrentUser) -> Response:
    """Turn them on for this browser, or change its choices."""
    if webpush.public_key() is None:
        raise AppError("push_unavailable", "Notifications are not available right now.", 503)
    await service.keep_device(db, user.id, **body.model_dump())
    return Response(status_code=204)


@router.post("/device/off", status_code=204)
async def off(body: OffIn, db: Session, user: CurrentUser) -> Response:
    await service.drop_device(db, user.id, body.endpoint)
    return Response(status_code=204)
