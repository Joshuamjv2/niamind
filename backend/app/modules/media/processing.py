"""Turn an uploaded picture into safe, small WebP copies.

This is the part that makes uploads safe to publish:
- the file is decoded for real, so anything that is not a picture is refused (SVG, GIF, HTML, ...);
- very large pixel counts are refused before decoding (decompression bombs);
- the phone's rotation is applied, then ALL metadata is dropped (GPS location, camera, time);
- copies are re-encoded from pixels, so nothing hidden in the original survives.
Runs in a worker thread: it is CPU work.
"""

import io
from dataclasses import dataclass

import pillow_heif
from PIL import Image, ImageCms, ImageOps, UnidentifiedImageError, features

pillow_heif.register_heif_opener()

# 1200 covers a phone's full screen (about 400 points wide at 3x) without loading the 1600 copy
SIZES = (320, 800, 1200, 1600)
# AVIF at this quality measured a little sharper than WebP at 80, and about a quarter smaller
AVIF_QUALITY = 60
HAS_AVIF = features.check("avif") is True
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "HEIF"}


class ImageRejected(Exception):
    """The file cannot be published. `code` is stable and shown to the client."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Variant:
    width: int
    height: int
    data: bytes  # WebP: every browser we support shows it
    avif: bytes | None = (
        None  # smaller still, for browsers that take it; None if it could not be made
    )


@dataclass(frozen=True)
class Processed:
    width: int  # of the biggest copy
    height: int
    placeholder: str
    variants: list[Variant]


_SRGB = ImageCms.createProfile("sRGB")


def _to_srgb(im: Image.Image) -> Image.Image:
    icc = im.info.get("icc_profile")
    if not icc or im.mode not in {"RGB", "RGBA"}:
        return im
    try:
        src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
        converted = ImageCms.profileToProfile(im, src, _SRGB, outputMode=im.mode)
        return converted if converted is not None else im
    except (ImageCms.PyCMSError, OSError):
        return im  # an odd profile is not worth refusing a photo for


def _average_colour(im: Image.Image) -> str:
    px = im.convert("RGB").resize((1, 1), Image.Resampling.BOX).getpixel((0, 0))
    assert isinstance(px, tuple)
    r, g, b = px[:3]
    return f"#{r:02x}{g:02x}{b:02x}"


def _avif(im: Image.Image, quality: int) -> bytes | None:
    if not HAS_AVIF:
        return None
    try:
        buf = io.BytesIO()
        im.save(buf, "AVIF", quality=quality, speed=6)  # no exif/icc passed, as with WebP
        return buf.getvalue()
    except (OSError, ValueError):
        return None  # the WebP copy is enough on its own


def process_image(
    data: bytes, *, max_pixels: int, quality: int, avif_quality: int | None = AVIF_QUALITY
) -> Processed:
    Image.MAX_IMAGE_PIXELS = max_pixels  # Pillow warns at this size, errors at twice as much
    try:
        probe = Image.open(io.BytesIO(data))
        fmt = probe.format
        if fmt not in ALLOWED_FORMATS:
            raise ImageRejected("unsupported_format")
        if probe.width * probe.height > max_pixels:
            raise ImageRejected("too_many_pixels")
        probe.verify()  # cheap structural check; the real decode below catches the rest

        opened = Image.open(io.BytesIO(data))
        if fmt == "JPEG":
            # JPEG can be decoded at a fraction of its size: far less memory for big photos
            opened.draft("RGB", (max(SIZES), max(SIZES)))
        opened.seek(0)  # animated PNG/WebP: first frame only
        opened.load()
    except ImageRejected:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ImageRejected("too_many_pixels") from None
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, EOFError, SyntaxWarning):
        raise ImageRejected("not_an_image") from None

    im: Image.Image = ImageOps.exif_transpose(
        opened
    )  # apply the phone's rotation, then metadata is not kept at all
    has_alpha = im.mode in {"RGBA", "LA"} or "transparency" in im.info
    im = _to_srgb(im.convert("RGBA" if has_alpha else "RGB"))
    if im.width < 1 or im.height < 1:
        raise ImageRejected("not_an_image")

    widths = [w for w in SIZES if w < im.width] + [min(im.width, max(SIZES))]
    variants: list[Variant] = []
    for w in sorted(set(widths)):
        h = max(1, round(im.height * w / im.width))
        copy = im if w == im.width else im.resize((w, h), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        copy.save(
            buf, "WEBP", quality=quality, method=4
        )  # no exif/icc passed: nothing is carried over
        avif = _avif(copy, avif_quality) if avif_quality else None
        variants.append(Variant(w, copy.height, buf.getvalue(), avif))
    biggest = variants[-1]
    return Processed(biggest.width, biggest.height, _average_colour(im), variants)
