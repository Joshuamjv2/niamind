"""Voice notes in posts: uploaded, converted so every phone plays them, used once, cleaned up."""

import shutil
import subprocess
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import update

from app import audio
from app.db import SessionLocal
from app.modules.media.storage import LocalStorage
from app.modules.voice import service
from app.modules.voice.models import VoiceNote
from tests.api.test_rooms import WEBM, person

pytestmark = pytest.mark.usefixtures("seeded")


async def upload(
    client: httpx.AsyncClient, h: dict[str, str], data: bytes = WEBM, secs: int = 5
) -> httpx.Response:
    return await client.post(
        f"/v1/voice?secs={secs}",
        headers={**h, "content-type": "audio/webm;codecs=opus"},
        content=data,
    )


async def post(client: httpx.AsyncClient, h: dict[str, str], ref: str) -> httpx.Response:
    return await client.post(
        "/v1/posts",
        headers=h,
        json={"space_id": "night-owls", "kind": "voice", "voice": {"ref": ref, "secs": 5}},
    )


async def test_a_voice_post_plays_for_everyone(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a = await person(client, 1, "night-owls")
    b = await person(client, 2, "night-owls")
    up = await upload(client, a)
    assert up.status_code == 201
    ref = up.json()["ref"]
    r = await post(client, a, ref)
    assert r.status_code == 201
    pid = r.json()["id"]
    seen = (await client.get(f"/v1/posts/{pid}", headers=b)).json()["voice"]
    assert seen["ref"] == ref and seen["secs"] == 5 and seen["url"]
    played = await client.get("/media/" + seen["url"].split("/media/", 1)[1])
    assert played.status_code == 200

    # one recording, one post
    again = await post(client, a, ref)
    assert again.status_code == 422 and again.json()["error"]["code"] == "voice_missing"
    # someone else's recording can't be posted as yours
    mine = (await upload(client, a)).json()["ref"]
    assert (await post(client, b, mine)).json()["error"]["code"] == "voice_missing"
    # a recording kept only on the phone would be silent for everyone else
    assert (await post(client, a, "device:abc123")).json()["error"]["code"] == "voice_missing"

    # deleting the post deletes the sound
    pid = r.json()["id"]
    assert len(list((storage.root / "public" / "voice").rglob("*.*"))) == 2
    assert (await client.delete(f"/v1/me/posts/{pid}", headers=a)).status_code == 204
    assert len(list((storage.root / "public" / "voice").rglob("*.*"))) == 1


async def test_anything_that_is_not_audio_is_refused(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a = await person(client, 1, "night-owls")
    r = await upload(client, a, data=b"<html>not a sound</html>")
    assert r.status_code == 415 and r.json()["error"]["code"] == "bad_audio"
    r = await client.post(
        "/v1/voice?secs=5", headers={**a, "content-type": "text/html"}, content=WEBM
    )
    assert r.status_code == 415


async def test_recordings_never_posted_are_swept_after_a_day(
    client: httpx.AsyncClient, storage: LocalStorage
) -> None:
    a = await person(client, 1, "night-owls")
    await upload(client, a)
    async with SessionLocal() as db:
        assert await service.sweep(db) == 0
        await db.execute(update(VoiceNote).values(created_at=datetime.now(UTC) - timedelta(days=2)))
        await db.commit()
        assert await service.sweep(db) == 1
    assert list((storage.root / "public" / "voice").rglob("*.*")) == []


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="needs ffmpeg")
async def test_a_real_recording_becomes_aac_that_every_phone_plays(tmp_path: Path) -> None:
    src = tmp_path / "note.webm"
    ffmpeg = shutil.which("ffmpeg") or "ffmpeg"
    subprocess.run(  # noqa: ASYNC221, S603 (a fixed command, in a test)
        [
            ffmpeg,
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=1",
            "-c:a",
            "libopus",
            str(src),
        ],
        check=True,
    )
    data, ctype, ext = await audio.playable_everywhere(src.read_bytes(), "audio/webm")
    assert (ctype, ext) == ("audio/mp4", "m4a")
    assert data[4:8] == b"ftyp"
