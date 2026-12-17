from fastapi import APIRouter, Query, Request
from pydantic import BaseModel

from app.config import get_settings
from app.errors import AppError
from app.modules.accounts.deps import CurrentUser, Session
from app.modules.voice import service

router = APIRouter(prefix="/v1/voice", tags=["voice"])


class VoiceOut(BaseModel):
    ref: str
    secs: int
    url: str | None


@router.post("", response_model=VoiceOut, status_code=201)
async def upload(
    request: Request, db: Session, user: CurrentUser, secs: int = Query(ge=1, le=60)
) -> VoiceOut:
    """A voice note for a post: send the recording itself as the body (audio/webm, ogg, mp4, mpeg or aac), up to
    a minute. It's converted so every phone can play it. Put the returned `ref` in the post. `bad_audio`, `too_big`."""
    limit = get_settings().room_voice_max_bytes
    if int(request.headers.get("content-length") or 0) > limit:
        raise AppError("too_big", "That recording is too long to send.", 413)
    data = await request.body()
    if not data or len(data) > limit:
        raise AppError(
            "too_big" if data else "bad_audio",
            "That recording could not be sent.",
            413 if data else 415,
        )
    note = await service.save(db, user.id, data, request.headers.get("content-type", ""), secs)
    return VoiceOut(ref=f"media:{note.id.hex}", secs=note.secs, url=service.url(note.key))
