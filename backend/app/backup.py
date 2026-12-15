"""Database backups: once a day the worker copies the whole database to a private R2 bucket.

The copy is a pg_dump in its compressed "custom" format, streamed straight to the bucket (nothing is
written to the server's disk). One file per day, named by date; the oldest are deleted after
BACKUP_KEEP_DAYS. Photos already live in R2, so the database is the only thing that needs this.

The bucket must be private and separate from the photo bucket: the photo bucket is public.
To restore, see deploy/README.md.
"""

import logging
import os
import subprocess
import tempfile
from datetime import UTC, date, datetime, timedelta
from typing import Any
from urllib.parse import unquote, urlsplit

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from app.config import get_settings

log = logging.getLogger("niamind.backup")

PREFIX = "daily/"


def enabled() -> bool:
    s = get_settings()
    return bool(
        s.backup_bucket and s.s3_endpoint_url and s.s3_access_key_id and s.s3_secret_access_key
    )


def _client() -> Any:
    s = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=s.s3_endpoint_url,
        region_name=s.s3_region,
        aws_access_key_id=s.s3_access_key_id,
        aws_secret_access_key=s.s3_secret_access_key,
        config=Config(signature_version="s3v4", retries={"max_attempts": 3, "mode": "standard"}),
    )


def key_for(day: date) -> str:
    return f"{PREFIX}niamind-{day.isoformat()}.dump"


def pg_env(database_url: str) -> dict[str, str]:
    """The app's SQLAlchemy address as libpq settings. The password goes in the environment, never on
    the command line (where other processes could see it)."""
    u = urlsplit(database_url)
    return {
        "PGHOST": u.hostname or "localhost",
        "PGPORT": str(u.port or 5432),
        "PGUSER": unquote(u.username or ""),
        "PGPASSWORD": unquote(u.password or ""),
        "PGDATABASE": u.path.lstrip("/"),
    }


def _exists(client: Any, bucket: str, key: str) -> bool:
    try:
        client.head_object(Bucket=bucket, Key=key)
        return True
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
            return False
        raise


def run(
    client: Any | None = None, today: date | None = None, force: bool = False
) -> dict[str, Any]:
    """Make today's backup if there isn't one yet (or always, with force), then drop the old ones."""
    s = get_settings()
    if not enabled():
        return {"skipped": "BACKUP_BUCKET is not set"}
    client = client or _client()
    bucket = s.backup_bucket or ""
    today = today or datetime.now(UTC).date()
    key = key_for(today)
    if not force and _exists(client, bucket, key):
        return {"skipped": "today's backup is already there"}

    env = {**os.environ, **pg_env(s.database_url)}
    cmd = ["pg_dump", "--format=custom", "--compress=6", "--no-owner", "--no-privileges"]
    # pg_dump's messages go to a small temporary file, so a chatty dump can never block the stream
    with (
        tempfile.TemporaryFile() as errors,
        # a fixed command; nothing a person typed goes into it
        subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=errors, env=env) as proc,  # noqa: S603
    ):
        assert proc.stdout is not None
        try:
            client.upload_fileobj(
                proc.stdout, bucket, key, ExtraArgs={"ContentType": "application/octet-stream"}
            )
        finally:
            code = proc.wait()
            errors.seek(0)
            err = errors.read().decode(errors="replace").strip()
    if code != 0:
        # a half-written copy is worse than none: take it away, and try again next round
        client.delete_object(Bucket=bucket, Key=key)
        raise RuntimeError(f"pg_dump failed ({code}): {err[-500:]}")
    size = client.head_object(Bucket=bucket, Key=key).get("ContentLength", 0)
    pruned = prune(client, bucket, today, s.backup_keep_days)
    log.info("backup %s: %s bytes, %s old ones removed", key, size, pruned)
    return {"key": key, "bytes": size, "pruned": pruned}


def prune(client: Any, bucket: str, today: date, keep_days: int) -> int:
    """Delete daily copies older than keep_days. Only files named like ours are touched."""
    cutoff = today - timedelta(days=keep_days)
    old: list[dict[str, str]] = []
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=PREFIX):
        for obj in page.get("Contents", []):
            name = obj["Key"].removeprefix(f"{PREFIX}niamind-").removesuffix(".dump")
            try:
                day = date.fromisoformat(name)
            except ValueError:
                continue
            if day < cutoff:
                old.append({"Key": obj["Key"]})
    for i in range(0, len(old), 1000):
        client.delete_objects(Bucket=bucket, Delete={"Objects": old[i : i + 1000], "Quiet": True})
    return len(old)
