import time
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import boto3
import pytest
from botocore.stub import Stubber

from app.config import Settings
from app.modules.media import storage as storage_module
from app.modules.media.storage import LocalStorage, S3Storage


def test_local_storage_refuses_to_leave_its_folder(tmp_path: Path) -> None:
    s = LocalStorage(tmp_path)
    with pytest.raises(ValueError, match="bad key"):
        s.save_incoming("../../etc/evil", b"x")
    with pytest.raises(ValueError, match="bad key"):
        s._path("public", "/etc/passwd")


def test_local_signed_upload_round_trip_and_tampering(tmp_path: Path) -> None:
    s = LocalStorage(tmp_path)
    signed = s.signed_upload("incoming/u/1.jpg", "image/jpeg", 123, 60)
    q = {k: v[0] for k, v in parse_qs(urlparse(signed.url).query).items()}
    assert s.verify_upload(q["key"], "image/jpeg", 123, int(q["exp"]), q["sig"])
    assert not s.verify_upload(q["key"], "image/png", 123, int(q["exp"]), q["sig"])  # other type
    assert not s.verify_upload(q["key"], "image/jpeg", 124, int(q["exp"]), q["sig"])  # other size
    assert not s.verify_upload("incoming/u/2.jpg", "image/jpeg", 123, int(q["exp"]), q["sig"])
    assert not s.verify_upload(q["key"], "image/jpeg", 123, int(time.time()) - 1, q["sig"])


def test_local_public_url_matches_the_served_folder(tmp_path: Path) -> None:
    s = LocalStorage(tmp_path)
    assert s.public_url("photos/abc/320.webp") == "https://api.test/media/photos/abc/320.webp"


def _s3(monkeypatch: pytest.MonkeyPatch) -> S3Storage:
    settings = Settings(
        media_storage="s3",
        s3_endpoint_url="https://acct.r2.cloudflarestorage.com",
        s3_access_key_id="AKIATEST",
        s3_secret_access_key="secret",
        s3_bucket_incoming="niamind-incoming",
        s3_bucket_public="niamind-public",
        media_public_base_url="https://img.example.com/",
    )
    monkeypatch.setattr(storage_module, "get_settings", lambda: settings)
    return S3Storage()


def test_s3_signed_upload_pins_size_and_type(monkeypatch: pytest.MonkeyPatch) -> None:
    signed = _s3(monkeypatch).signed_upload("incoming/u/1.jpg", "image/jpeg", 5000, 600)
    url = urlparse(signed.url)
    q = parse_qs(url.query)
    assert "niamind-incoming" in signed.url  # goes to the private bucket
    assert url.path.endswith("/incoming/u/1.jpg")
    signed_headers = q["X-Amz-SignedHeaders"][0].split(";")
    assert "content-length" in signed_headers and "content-type" in signed_headers
    assert q["X-Amz-Expires"] == ["600"]
    assert signed.headers == {"Content-Type": "image/jpeg"}


def test_s3_public_url_uses_the_cdn_address(monkeypatch: pytest.MonkeyPatch) -> None:
    assert (
        _s3(monkeypatch).public_url("photos/abc/800.webp")
        == "https://img.example.com/photos/abc/800.webp"
    )


async def test_s3_head_read_write_delete(monkeypatch: pytest.MonkeyPatch) -> None:
    client = boto3.client(
        "s3",
        endpoint_url="https://acct.r2.cloudflarestorage.com",
        region_name="auto",
        aws_access_key_id="a",
        aws_secret_access_key="b",
    )
    s3 = _s3(monkeypatch)
    s3._client = client
    with Stubber(client) as stub:
        stub.add_response(
            "head_object", {"ContentLength": 42}, {"Bucket": "niamind-incoming", "Key": "k"}
        )
        stub.add_client_error(
            "head_object", "404", expected_params={"Bucket": "niamind-incoming", "Key": "gone"}
        )
        stub.add_response(
            "put_object",
            {},
            {
                "Bucket": "niamind-public",
                "Key": "public/x.webp",
                "Body": b"data",
                "ContentType": "image/webp",
                "CacheControl": "public, max-age=31536000, immutable",
            },
        )
        stub.add_response(
            "delete_objects",
            {},
            {
                "Bucket": "niamind-public",
                "Delete": {"Objects": [{"Key": "a"}, {"Key": "b"}], "Quiet": True},
            },
        )
        stub.add_response(
            "delete_objects",
            {},
            {
                "Bucket": "niamind-incoming",
                "Delete": {"Objects": [{"Key": "removed/a"}, {"Key": "removed/b"}], "Quiet": True},
            },
        )
        stub.add_response("delete_object", {}, {"Bucket": "niamind-incoming", "Key": "k"})
        info = await s3.head_incoming("k")
        assert info is not None and info.size == 42
        assert await s3.head_incoming("gone") is None
        await s3.write_public("public/x.webp", b"data", "image/webp")
        await s3.delete_public(["a", "b"])
        await s3.delete_incoming("k")
        stub.assert_no_pending_responses()


def test_production_refuses_local_photo_storage() -> None:
    with pytest.raises(ValueError, match="MEDIA_STORAGE"):
        Settings(
            app_env="production",
            secret_key="x" * 40,
            cookie_secure=True,
            media_storage="local",
        )


def test_s3_needs_all_its_settings() -> None:
    with pytest.raises(ValueError, match="S3_BUCKET_PUBLIC"):
        Settings(
            media_storage="s3",
            s3_endpoint_url="https://x",
            s3_access_key_id="a",
            s3_secret_access_key="b",
        )


async def test_s3_moves_taken_down_files_to_the_private_bucket_and_back(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    s3 = _s3(monkeypatch)
    assert s3.has_private_place()
    client = boto3.client(
        "s3",
        endpoint_url="https://acct.r2.cloudflarestorage.com",
        region_name="auto",
        aws_access_key_id="a",
        aws_secret_access_key="b",
    )
    s3._client = client
    out = {"Bucket": "niamind-public", "Key": "photos/t/320.webp"}
    away = {"Bucket": "niamind-incoming", "Key": "removed/photos/t/320.webp"}
    with Stubber(client) as stub:
        stub.add_response("copy_object", {}, {**away, "CopySource": out})
        stub.add_response("delete_object", {}, out)
        # already moved: skipped, and nothing is deleted
        stub.add_client_error(
            "copy_object", "NoSuchKey", expected_params={**away, "CopySource": out}
        )
        stub.add_response("copy_object", {}, {**out, "CopySource": away})
        stub.add_response("delete_object", {}, away)
        await s3.put_away(["photos/t/320.webp"])
        await s3.put_away(["photos/t/320.webp"])
        await s3.bring_back(["photos/t/320.webp"])
        stub.assert_no_pending_responses()
