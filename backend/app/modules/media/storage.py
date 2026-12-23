"""Where photo files live. `local` writes to a folder (development); `s3` talks to R2/B2/S3.

Uploads go straight from the browser to the private "incoming" place with a short-lived signed address,
so photo bytes never pass through this server on the way in. Processed copies are written to the
"public" place under an unguessable folder and served by the CDN. What the team takes down waits in the
private place (`put_away`), so its address stops working but it can still be brought back.
"""

import asyncio
import hashlib
import hmac
import logging
import time
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Protocol

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError

from app.config import get_settings

log = logging.getLogger(__name__)

IMMUTABLE = "public, max-age=31536000, immutable"


AWAY = "removed/"  # where files taken down wait, in the private place
MISSING = ("404", "NoSuchKey", "NotFound")


@dataclass(frozen=True)
class SignedUpload:
    url: str
    headers: dict[str, str]
    expires_in: int


@dataclass(frozen=True)
class ObjectInfo:
    size: int


class Storage(Protocol):
    def signed_upload(
        self, key: str, content_type: str, size: int, expires: int
    ) -> SignedUpload: ...
    async def head_incoming(self, key: str) -> ObjectInfo | None: ...
    async def read_incoming(self, key: str, limit: int) -> bytes: ...
    async def write_public(self, key: str, data: bytes, content_type: str) -> None: ...
    async def read_public(self, key: str, limit: int) -> bytes: ...
    async def delete_incoming(self, key: str) -> None: ...
    async def delete_public(self, keys: list[str]) -> None: ...  # the put-away copies too
    def has_private_place(self) -> bool: ...
    async def put_away(self, keys: list[str]) -> None: ...
    async def bring_back(self, keys: list[str]) -> None: ...
    def public_url(self, key: str) -> str: ...


# ---------------------------------------------------------------------------------------- S3 / R2


class S3Storage:
    def __init__(self, client: Any | None = None) -> None:
        s = get_settings()
        self._incoming = s.s3_bucket_incoming or s.s3_bucket_public or ""
        self._public = s.s3_bucket_public or ""
        self._base = (s.media_public_base_url or "").rstrip("/")
        self._client = client or boto3.client(
            "s3",
            endpoint_url=s.s3_endpoint_url,
            region_name=s.s3_region,
            aws_access_key_id=s.s3_access_key_id,
            aws_secret_access_key=s.s3_secret_access_key,
            config=Config(
                signature_version="s3v4", retries={"max_attempts": 3, "mode": "standard"}
            ),
        )

    def signed_upload(self, key: str, content_type: str, size: int, expires: int) -> SignedUpload:
        # ContentLength and ContentType are part of the signature: the browser must send exactly
        # this size and type, or the storage service refuses the upload.
        url = self._client.generate_presigned_url(
            "put_object",
            Params={
                "Bucket": self._incoming,
                "Key": key,
                "ContentType": content_type,
                "ContentLength": size,
            },
            ExpiresIn=expires,
            HttpMethod="PUT",
        )
        return SignedUpload(url, {"Content-Type": content_type}, expires)

    async def head_incoming(self, key: str) -> ObjectInfo | None:
        try:
            r = await asyncio.to_thread(self._client.head_object, Bucket=self._incoming, Key=key)
        except ClientError as e:
            if e.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
                return None
            raise
        return ObjectInfo(size=int(r["ContentLength"]))

    async def read_incoming(self, key: str, limit: int) -> bytes:
        return await self._read(self._incoming, key, limit)

    async def read_public(self, key: str, limit: int) -> bytes:
        return await self._read(self._public, key, limit)

    async def _read(self, bucket: str, key: str, limit: int) -> bytes:
        def _read() -> bytes:
            r = self._client.get_object(Bucket=bucket, Key=key)
            data: bytes = r["Body"].read(limit + 1)
            return data

        data = await asyncio.to_thread(_read)
        if len(data) > limit:
            raise ValueError("object larger than the limit")
        return data

    async def write_public(self, key: str, data: bytes, content_type: str) -> None:
        await asyncio.to_thread(
            self._client.put_object,
            Bucket=self._public,
            Key=key,
            Body=data,
            ContentType=content_type,
            CacheControl=IMMUTABLE,
        )

    async def delete_incoming(self, key: str) -> None:
        await asyncio.to_thread(self._client.delete_object, Bucket=self._incoming, Key=key)

    async def delete_public(self, keys: list[str]) -> None:
        await self._delete(self._public, keys)
        if self.has_private_place():
            await self._delete(self._incoming, [AWAY + k for k in keys])

    async def _delete(self, bucket: str, keys: list[str]) -> None:
        for i in range(0, len(keys), 1000):
            chunk = keys[i : i + 1000]
            await asyncio.to_thread(
                self._client.delete_objects,
                Bucket=bucket,
                Delete={"Objects": [{"Key": k} for k in chunk], "Quiet": True},
            )

    def has_private_place(self) -> bool:
        return bool(self._incoming) and self._incoming != self._public

    async def put_away(self, keys: list[str]) -> None:
        await self._move([(self._public, k, self._incoming, AWAY + k) for k in keys])

    async def bring_back(self, keys: list[str]) -> None:
        await self._move([(self._incoming, AWAY + k, self._public, k) for k in keys])

    async def _move(self, files: list[tuple[str, str, str, str]]) -> None:
        """Copy, then delete the original. A file already moved is skipped, so this can be run again."""
        gate = asyncio.Semaphore(8)

        def one(from_bucket: str, from_key: str, to_bucket: str, to_key: str) -> None:
            try:
                self._client.copy_object(
                    Bucket=to_bucket,
                    Key=to_key,
                    CopySource={"Bucket": from_bucket, "Key": from_key},
                )
            except ClientError as e:
                if e.response.get("Error", {}).get("Code") in MISSING:
                    return
                raise
            self._client.delete_object(Bucket=from_bucket, Key=from_key)

        async def gated(f: tuple[str, str, str, str]) -> None:
            async with gate:
                await asyncio.to_thread(one, *f)

        await asyncio.gather(*(gated(f) for f in files))

    def public_url(self, key: str) -> str:
        return f"{self._base}/{key}"


# ------------------------------------------------------------------------------------------ local


def _local_signature(secret: str, key: str, content_type: str, size: int, exp: int) -> str:
    msg = f"{key}\n{content_type}\n{size}\n{exp}".encode()
    return hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()


class LocalStorage:
    """Development storage. The signed address points at this API (PUT /v1/media/local-upload)."""

    def __init__(self, root: str | Path | None = None) -> None:
        s = get_settings()
        self.root = Path(root or s.media_local_dir).resolve()
        (self.root / "incoming").mkdir(parents=True, exist_ok=True)
        (self.root / "public").mkdir(parents=True, exist_ok=True)
        self._api = s.public_api_url.rstrip("/")
        self._base = (s.media_public_base_url or f"{self._api}/media").rstrip("/")
        self._secret = s.secret_key

    def _path(self, area: str, key: str) -> Path:
        base = (self.root / area).resolve()
        path = (base / key).resolve()
        if base not in path.parents:  # never leave the media folder, whatever the key says
            raise ValueError("bad key")
        return path

    def signed_upload(self, key: str, content_type: str, size: int, expires: int) -> SignedUpload:
        exp = int(time.time()) + expires
        sig = _local_signature(self._secret, key, content_type, size, exp)
        url = f"{self._api}/v1/media/local-upload?key={key}&size={size}&exp={exp}&sig={sig}"
        return SignedUpload(url, {"Content-Type": content_type}, expires)

    def verify_upload(self, key: str, content_type: str, size: int, exp: int, sig: str) -> bool:
        if exp < time.time():
            return False
        expected = _local_signature(self._secret, key, content_type, size, exp)
        return hmac.compare_digest(expected, sig)

    def save_incoming(self, key: str, data: bytes) -> None:
        path = self._path("incoming", key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    async def head_incoming(self, key: str) -> ObjectInfo | None:
        path = self._path("incoming", key)
        return ObjectInfo(path.stat().st_size) if path.is_file() else None

    async def read_incoming(self, key: str, limit: int) -> bytes:
        return self._read("incoming", key, limit)

    async def read_public(self, key: str, limit: int) -> bytes:
        return self._read("public", key, limit)

    def _read(self, area: str, key: str, limit: int) -> bytes:
        data = self._path(area, key).read_bytes()
        if len(data) > limit:
            raise ValueError("object larger than the limit")
        return data

    async def write_public(self, key: str, data: bytes, content_type: str) -> None:
        path = self._path("public", key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    async def delete_incoming(self, key: str) -> None:
        self._path("incoming", key).unlink(missing_ok=True)

    async def delete_public(self, keys: list[str]) -> None:
        for k in keys:
            self._path("public", k).unlink(missing_ok=True)
            self._path("incoming", AWAY + k).unlink(missing_ok=True)

    def has_private_place(self) -> bool:
        return True

    async def put_away(self, keys: list[str]) -> None:
        for k in keys:
            self._move(self._path("public", k), self._path("incoming", AWAY + k))

    async def bring_back(self, keys: list[str]) -> None:
        for k in keys:
            self._move(self._path("incoming", AWAY + k), self._path("public", k))

    def _move(self, source: Path, to: Path) -> None:
        if source.is_file():
            to.parent.mkdir(parents=True, exist_ok=True)
            source.replace(to)

    def public_url(self, key: str) -> str:
        return f"{self._base}/{key}"

    def public_file(self, key: str) -> Path | None:
        try:
            path = self._path("public", key)
        except ValueError:  # a key that tries to leave the folder is just "not found"
            return None
        return path if path.is_file() else None


@lru_cache
def _storage() -> Storage | None:
    s = get_settings()
    if s.media_storage == "s3":
        return S3Storage()
    if s.media_storage == "local":
        return LocalStorage()
    return None


def get_storage() -> Storage | None:
    """None when MEDIA_STORAGE=disabled. Tests override this."""
    return _storage()
