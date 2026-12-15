import io
from typing import Any

import pytest
from PIL import Image

from app.modules.media.processing import ImageRejected, process_image
from tests.helpers import make_image

LIMIT = 10_000_000


def run(data: bytes, **kw: int) -> object:
    return process_image(data, max_pixels=kw.get("max_pixels", LIMIT), quality=80)


def test_makes_four_sizes_in_webp_and_avif_for_a_big_photo() -> None:
    out = process_image(make_image(size=(2400, 1600)), max_pixels=LIMIT, quality=80)
    assert [v.width for v in out.variants] == [320, 800, 1200, 1600]
    assert [v.height for v in out.variants] == [213, 533, 800, 1067]
    for v in out.variants:
        im = Image.open(io.BytesIO(v.data))
        assert im.format == "WEBP"
        assert im.width == v.width
        assert v.avif is not None
        av = Image.open(io.BytesIO(v.avif))
        assert av.format == "AVIF" and av.size == (v.width, v.height)
    assert (out.width, out.height) == (1600, 1067)


def test_small_photo_is_never_enlarged() -> None:
    out = process_image(make_image(size=(500, 300)), max_pixels=LIMIT, quality=80)
    assert [v.width for v in out.variants] == [320, 500]


def test_tiny_photo_gets_one_copy() -> None:
    out = process_image(make_image(size=(120, 90)), max_pixels=LIMIT, quality=80)
    assert [v.width for v in out.variants] == [120]


def test_avif_can_be_switched_off() -> None:
    out = process_image(make_image(size=(900, 600)), max_pixels=LIMIT, quality=80, avif_quality=0)
    assert all(v.avif is None for v in out.variants)


def test_a_failed_avif_leaves_the_webp(monkeypatch: pytest.MonkeyPatch) -> None:
    real = Image.Image.save

    def save(self: Image.Image, fp: Any, format: str | None = None, **kw: Any) -> None:  # noqa: A002
        if format == "AVIF":
            raise OSError("encoder")
        real(self, fp, format, **kw)

    monkeypatch.setattr(Image.Image, "save", save)
    out = process_image(make_image(size=(900, 600)), max_pixels=LIMIT, quality=80)
    assert out.variants and all(v.avif is None and v.data for v in out.variants)


def test_location_and_camera_data_is_removed_and_rotation_applied() -> None:
    from PIL import Image as PILImage

    exif = PILImage.Exif()
    exif[0x0112] = 6  # rotate 90 degrees when displayed
    exif[0x010F] = "SecretCameraMaker"
    gps = exif.get_ifd(0x8825)
    gps[1], gps[2] = "N", (0.0, 20.0, 0.0)
    gps[3], gps[4] = "E", (32.0, 35.0, 0.0)
    data = make_image(size=(900, 600), exif=exif.tobytes())
    assert b"SecretCameraMaker" in data  # the test file really has the metadata

    out = process_image(data, max_pixels=LIMIT, quality=80)
    for v in out.variants:
        assert b"SecretCameraMaker" not in v.data
        assert b"Exif" not in v.data
        assert not Image.open(io.BytesIO(v.data)).getexif()
        assert v.avif is not None
        assert b"SecretCameraMaker" not in v.avif and b"Exif" not in v.avif
        assert not Image.open(io.BytesIO(v.avif)).getexif()
    assert out.width < out.height  # 900x600 turned upright: 600x900, so portrait


def test_transparency_is_kept_for_png() -> None:
    out = process_image(make_image("PNG", (400, 400), alpha=True), max_pixels=LIMIT, quality=80)
    assert Image.open(io.BytesIO(out.variants[-1].data)).mode == "RGBA"


def test_placeholder_is_the_average_colour() -> None:
    out = process_image(make_image(colour="#ff0000"), max_pixels=LIMIT, quality=80)
    assert out.placeholder.startswith("#f") and out.placeholder.endswith("0000")


def test_iphone_heic_is_accepted() -> None:
    out = process_image(make_image("HEIF", (800, 600)), max_pixels=LIMIT, quality=80)
    assert out.variants[-1].width == 800


def test_wide_gamut_profile_does_not_break() -> None:
    from PIL import ImageCms

    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    out = process_image(make_image(icc_profile=icc), max_pixels=LIMIT, quality=80)
    assert out.variants


@pytest.mark.parametrize(
    ("data", "code"),
    [
        (
            b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>",
            "not_an_image",
        ),
        (b"<html><script>alert(1)</script></html>", "not_an_image"),
        (b"", "not_an_image"),
        (b"\xff\xd8\xff\xe0 truncated", "not_an_image"),
        (make_image("GIF", (50, 50)), "unsupported_format"),
        (make_image("BMP", (50, 50)), "unsupported_format"),
    ],
)
def test_things_that_are_not_safe_photos_are_refused(data: bytes, code: str) -> None:
    with pytest.raises(ImageRejected) as e:
        process_image(data, max_pixels=LIMIT, quality=80)
    assert e.value.code == code


def test_huge_pixel_count_is_refused_before_decoding() -> None:
    bomb = make_image("PNG", (6000, 6000), colour="#ffffff")  # tiny file, 36 million pixels
    assert len(bomb) < 200_000
    with pytest.raises(ImageRejected) as e:
        process_image(bomb, max_pixels=10_000_000, quality=80)
    assert e.value.code == "too_many_pixels"


def test_photo_with_a_script_in_the_comment_is_just_pixels() -> None:
    data = make_image(comment=b"<script>alert(1)</script>")
    out = process_image(data, max_pixels=LIMIT, quality=80)
    assert all(b"<script>" not in v.data for v in out.variants)
