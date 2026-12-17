"""Voice notes: check what was sent really is audio, then turn it into one format every phone plays.

Phones record in different formats: Chrome and Android make WebM/Opus, iPhones make MP4/AAC, and older
iPhones cannot play WebM at all. So every note is converted to AAC in an MP4 file (.m4a), which plays
everywhere. The conversion uses ffmpeg (installed in the server image). Where ffmpeg is missing (a developer's
computer without it), the note is kept as it came, so nothing breaks; it just may not play on every phone.
"""

import asyncio
import logging
import shutil
import tempfile
from pathlib import Path

log = logging.getLogger(__name__)

AUDIO = {
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mp4": "m4a",
    "audio/mpeg": "mp3",
    "audio/aac": "aac",
}
CONVERT_SECONDS = 20


def sounds_like(data: bytes, ctype: str) -> bool:
    """Check the first bytes match the type the browser claimed, so nothing else is stored as audio."""
    head = data[:12]
    if ctype == "audio/webm":
        return head.startswith(b"\x1aE\xdf\xa3")
    if ctype == "audio/ogg":
        return head.startswith(b"OggS")
    if ctype == "audio/mp4":
        return head[4:8] == b"ftyp"
    if ctype == "audio/mpeg":
        return head.startswith(b"ID3") or (
            len(head) > 1 and head[0] == 0xFF and head[1] & 0xE0 == 0xE0
        )
    return len(head) > 1 and head[0] == 0xFF and head[1] & 0xF6 == 0xF0  # aac (adts)


def clean_type(content_type: str) -> str | None:
    """The audio type sent, if it is one we take ("audio/webm;codecs=opus" → "audio/webm")."""
    ctype = content_type.split(";")[0].strip().lower()
    return ctype if ctype in AUDIO else None


async def playable_everywhere(data: bytes, ctype: str) -> tuple[bytes, str, str]:
    """(bytes, content type, file extension) of a version every phone can play: AAC in .m4a.
    Falls back to the original if ffmpeg is missing or the conversion fails."""
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg is None:
        return data, ctype, AUDIO[ctype]
    with tempfile.TemporaryDirectory(prefix="voice-") as tmp:
        src, out = Path(tmp) / f"in.{AUDIO[ctype]}", Path(tmp) / "out.m4a"
        src.write_bytes(data)
        proc = await asyncio.create_subprocess_exec(
            ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error",
            "-i", str(src), "-vn", "-map_metadata", "-1",
            "-ac", "1", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
            str(out),
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
        )  # fmt: skip
        try:
            _, err = await asyncio.wait_for(proc.communicate(), CONVERT_SECONDS)
        except TimeoutError:
            proc.kill()
            log.warning("voice note took too long to convert; kept as recorded")
            return data, ctype, AUDIO[ctype]
        if proc.returncode != 0 or not out.exists():
            log.warning("voice note could not be converted (%s); kept as recorded", err[-300:])
            return data, ctype, AUDIO[ctype]
        return out.read_bytes(), "audio/mp4", "m4a"
