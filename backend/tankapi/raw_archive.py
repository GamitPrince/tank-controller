"""The raw archive: every accepted batch message's original bytes, kept forever (S-124).

ADR-0007 decision 5(a): every original record is archived in file storage
forever, and a deep check on older detail reloads records from it. The archive
holds each message's payload exactly as it arrived, keyed by device, the UTC day
of receipt and the payload's SHA-256, so the same bytes delivered twice land on
the same key and overwrite it with identical content. The queue consumer keeps a
refused message in the same way under ``refused/`` (S-191); no scan points to it.

Two implementations share one small interface: :class:`FileArchive`, a local
directory for development and tests, and :class:`S3Archive`, which follows
S-117's audit copy (an injected boto3-style client and ``put_object``). The S3
archive is never run against a real bucket in this repository (ADR-0007 gates).
"""

from __future__ import annotations

import hashlib
import os
import tempfile
from collections.abc import Callable, Mapping
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any, Protocol
from urllib.parse import quote

ARCHIVE_PREFIX = "raw"
REFUSED_PREFIX = "refused"
# The folder of a refused message whose topic names no device.
NO_DEVICE = "unknown"
ARCHIVE_SUFFIX = ".cbor"
ENV_DIR = "TANKAPI_RAW_ARCHIVE_DIR"
ENV_BUCKET = "TANKAPI_RAW_ARCHIVE_S3_BUCKET"
ENV_REGION = "TANKAPI_RAW_ARCHIVE_S3_REGION"


class RawArchive(Protocol):
    """Somewhere a message's bytes can be kept under a key."""

    def put(self, key: str, payload: bytes) -> None:
        """Keep ``payload`` under ``key``; raise if it was not kept."""


def archive_key(device_id: str, payload: bytes, received_s: float) -> str:
    """``raw/<device>/<YYYY>/<MM>/<DD>/<sha256>.cbor`` for one message.

    The device ID is percent-encoded, dots included, so no key can name a
    parent folder or step outside its own device's folder.
    """
    digest = hashlib.sha256(payload).hexdigest()
    day = datetime.fromtimestamp(received_s, UTC).date()
    return f"{day_folder(device_id, day)}{digest}{ARCHIVE_SUFFIX}"


def refused_key(device_id: str | None, payload: bytes, received_s: float) -> str:
    """``refused/<device>/<YYYY>/<MM>/<DD>/<sha256>.cbor`` for a message that was refused."""
    key = archive_key(device_id or NO_DEVICE, payload, received_s)
    return REFUSED_PREFIX + key.removeprefix(ARCHIVE_PREFIX)


def day_folder(device_id: str, day: date) -> str:
    """``raw/<device>/<YYYY>/<MM>/<DD>/``: where a device's messages of one UTC day are."""
    device = quote(device_id, safe="").replace(".", "%2E")
    return f"{ARCHIVE_PREFIX}/{device}/{day:%Y/%m/%d}/"


class FileArchive:
    """A raw archive in a local directory."""

    def __init__(self, root: str | os.PathLike[str]) -> None:
        self.root = Path(root)

    def put(self, key: str, payload: bytes) -> None:
        target = self.root / key
        target.parent.mkdir(parents=True, exist_ok=True)
        # Write beside the target and rename, so a reader never sees half a message.
        handle, temporary = tempfile.mkstemp(dir=target.parent, suffix=".part")
        try:
            with os.fdopen(handle, "wb") as file:
                file.write(payload)
            os.replace(temporary, target)
        except BaseException:
            Path(temporary).unlink(missing_ok=True)
            raise


class S3Archive:
    """A raw archive in an S3 bucket, through an injected boto3-style client."""

    def __init__(self, s3_client: Any, bucket: str) -> None:
        self.s3_client = s3_client
        self.bucket = bucket

    def put(self, key: str, payload: bytes) -> None:
        self.s3_client.put_object(Bucket=self.bucket, Key=key, Body=payload)


def archive_from_env(
    s3_client_factory: Callable[[str | None], Any], environ: Mapping[str, str] | None = None
) -> RawArchive | None:
    """The archive the environment configures, or ``None`` when none is set.

    ``s3_client_factory`` makes an S3 client for a region; it is called only when
    a bucket is configured. This module imports no AWS library itself, so it keeps
    no route to a device (the guard in ``tests/test_alarm_rules.py``).
    """
    env = os.environ if environ is None else environ
    if env.get(ENV_DIR):
        return FileArchive(env[ENV_DIR])
    if env.get(ENV_BUCKET):
        return S3Archive(s3_client_factory(env.get(ENV_REGION) or None), env[ENV_BUCKET])
    return None
