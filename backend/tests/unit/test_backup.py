import shutil
from datetime import date
from typing import Any

import pytest
from botocore.exceptions import ClientError

from app import backup
from app.config import Settings
from tests.conftest import TEST_DATABASE_URL


class FakeBucket:
    """Just the parts of the S3 client the backup uses, kept in memory."""

    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}
        self.deleted: list[str] = []

    def head_object(self, Bucket: str, Key: str) -> dict[str, Any]:  # noqa: N803
        if Key not in self.files:
            raise ClientError({"Error": {"Code": "404"}}, "HeadObject")
        return {"ContentLength": len(self.files[Key])}

    def upload_fileobj(self, f: Any, bucket: str, key: str, ExtraArgs: Any = None) -> None:  # noqa: N803
        self.files[key] = f.read()

    def delete_object(self, Bucket: str, Key: str) -> None:  # noqa: N803
        self.files.pop(Key, None)
        self.deleted.append(Key)

    def delete_objects(self, Bucket: str, Delete: dict[str, Any]) -> None:  # noqa: N803
        for o in Delete["Objects"]:
            self.delete_object(Bucket, o["Key"])

    def get_paginator(self, _: str) -> Any:
        files = self.files

        class P:
            def paginate(self, Bucket: str, Prefix: str) -> list[dict[str, Any]]:  # noqa: N803
                return [{"Contents": [{"Key": k} for k in files if k.startswith(Prefix)]}]

        return P()


def _settings(monkeypatch: pytest.MonkeyPatch, **over: Any) -> None:
    s = Settings(
        database_url=over.pop("database_url", TEST_DATABASE_URL),
        s3_endpoint_url="https://acct.r2.cloudflarestorage.com",
        s3_access_key_id="key",
        s3_secret_access_key="secret",
        backup_bucket="niamind-backups",
        backup_keep_days=3,
        **over,
    )
    monkeypatch.setattr(backup, "get_settings", lambda: s)


def test_the_database_address_becomes_libpq_settings() -> None:
    env = backup.pg_env("postgresql+asyncpg://niamind:p%40ss@postgres:5433/niamind")
    assert env == {
        "PGHOST": "postgres",
        "PGPORT": "5433",
        "PGUSER": "niamind",
        "PGPASSWORD": "p@ss",
        "PGDATABASE": "niamind",
    }


def test_off_until_a_bucket_is_named(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(backup, "get_settings", lambda: Settings())
    assert not backup.enabled()
    assert "skipped" in backup.run(FakeBucket())


@pytest.mark.skipif(shutil.which("pg_dump") is None, reason="pg_dump is not installed here")
def test_a_daily_copy_once_a_day_and_old_ones_go(monkeypatch: pytest.MonkeyPatch) -> None:
    _settings(monkeypatch)
    bucket = FakeBucket()
    bucket.files["daily/niamind-2026-12-01.dump"] = b"old"
    bucket.files["daily/niamind-2026-12-14.dump"] = b"recent"
    bucket.files["daily/notes.txt"] = b"not ours"

    out = backup.run(bucket, today=date(2026, 12, 15))
    made = bucket.files["daily/niamind-2026-12-15.dump"]
    assert made.startswith(b"PGDMP")  # a real pg_dump archive
    assert out["bytes"] == len(made) and out["pruned"] == 1
    assert "daily/niamind-2026-12-01.dump" not in bucket.files  # older than 3 days
    assert {"daily/niamind-2026-12-14.dump", "daily/notes.txt"} <= set(bucket.files)

    # the worker asks every few minutes; the same day is made only once
    assert "skipped" in backup.run(bucket, today=date(2026, 12, 15))


@pytest.mark.skipif(shutil.which("pg_dump") is None, reason="pg_dump is not installed here")
def test_a_failed_dump_leaves_nothing_behind(monkeypatch: pytest.MonkeyPatch) -> None:
    _settings(monkeypatch, database_url="postgresql+asyncpg://nobody:wrong@127.0.0.1:1/none")
    bucket = FakeBucket()
    with pytest.raises(RuntimeError, match="pg_dump failed"):
        backup.run(bucket, today=date(2026, 12, 15))
    assert bucket.files == {} and bucket.deleted == ["daily/niamind-2026-12-15.dump"]
