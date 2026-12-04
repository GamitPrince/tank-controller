import hashlib
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from tankapi.consumer import _process_message
from tankapi.db import ScanRow
from tankapi.ingest import Accepted, Refused, ingest_message
from tankapi.raw_archive import (
    ENV_BUCKET,
    ENV_DIR,
    ENV_REGION,
    FileArchive,
    S3Archive,
    archive_from_env,
    archive_key,
)

pytestmark = pytest.mark.postgres

# The S-067 fixture: five simulator scans from device SIM-0001.
PAYLOAD = bytes.fromhex(
    (Path(__file__).parent / "fixtures" / "simulator-batch-cbor-hex.txt").read_text()
)
TOPIC = "tank/SIM-0001/records"
RECEIVED_S = 1_764_806_400.0  # 2025-12-04 00:00:00 UTC
DIGEST = hashlib.sha256(PAYLOAD).hexdigest()
KEY = f"raw/SIM-0001/2025/12/04/{DIGEST}.cbor"


class FailingArchive:
    def put(self, key: str, payload: bytes) -> None:
        raise OSError("archive unavailable")


def archive_keys(engine: Engine) -> list[str | None]:
    with Session(engine) as session:
        return list(session.scalars(select(ScanRow.archive_key).order_by(ScanRow.sequence)))


def test_key_names_device_utc_day_and_payload_digest() -> None:
    assert archive_key("SIM-0001", PAYLOAD, RECEIVED_S) == KEY


@pytest.mark.parametrize("device_id", ["..", "a/../b", "a\\b", "x y"])
def test_key_cannot_step_outside_its_device_folder(device_id: str) -> None:
    key = archive_key(device_id, PAYLOAD, RECEIVED_S)
    device = key.split("/")[1]
    assert ".." not in key and "\\" not in key and "/" not in device and " " not in device


def test_file_archive_keeps_the_exact_bytes_and_overwrites_with_the_same(tmp_path: Path) -> None:
    archive = FileArchive(tmp_path)
    archive.put(KEY, PAYLOAD)
    archive.put(KEY, PAYLOAD)

    assert (tmp_path / KEY).read_bytes() == PAYLOAD
    assert [p.name for p in (tmp_path / KEY).parent.iterdir()] == [f"{DIGEST}.cbor"]


def test_file_archive_leaves_no_partial_file_when_the_write_fails(tmp_path: Path) -> None:
    archive = FileArchive(tmp_path)
    failing = patch("tankapi.raw_archive.os.replace", side_effect=OSError("disk full"))
    with failing, pytest.raises(OSError):
        archive.put(KEY, PAYLOAD)

    assert list((tmp_path / KEY).parent.iterdir()) == []


def test_s3_archive_puts_the_payload_in_its_bucket() -> None:
    client = MagicMock()
    S3Archive(client, "raw-bucket").put(KEY, PAYLOAD)

    client.put_object.assert_called_once_with(Bucket="raw-bucket", Key=KEY, Body=PAYLOAD)


def test_archive_from_env(tmp_path: Path) -> None:
    factory = MagicMock()
    assert archive_from_env(factory, {}) is None
    file_archive = archive_from_env(factory, {ENV_DIR: str(tmp_path)})
    assert isinstance(file_archive, FileArchive) and file_archive.root == tmp_path
    factory.assert_not_called()

    s3 = archive_from_env(factory, {ENV_BUCKET: "raw-bucket", ENV_REGION: "ap-south-1"})
    factory.assert_called_once_with("ap-south-1")
    assert isinstance(s3, S3Archive) and s3.bucket == "raw-bucket"
    assert s3.s3_client is factory.return_value


def test_accepted_message_is_archived_and_its_scans_carry_the_key(
    engine: Engine, tmp_path: Path
) -> None:
    archive = FileArchive(tmp_path)
    with Session(engine) as session:
        result = ingest_message(session, TOPIC, PAYLOAD, lambda: RECEIVED_S, archive)

    assert result == Accepted(stored=5, skipped=0)
    assert (tmp_path / KEY).read_bytes() == PAYLOAD
    assert archive_keys(engine) == [KEY] * 5


def test_a_redelivered_scan_keeps_its_first_key(engine: Engine, tmp_path: Path) -> None:
    archive = FileArchive(tmp_path)
    with Session(engine) as session:
        ingest_message(session, TOPIC, PAYLOAD, lambda: RECEIVED_S, archive)
    with Session(engine) as session:
        later = RECEIVED_S + 86_400
        assert ingest_message(session, TOPIC, PAYLOAD, lambda: later, archive) == Accepted(0, 5)

    assert archive_keys(engine) == [KEY] * 5


def test_without_an_archive_scans_have_no_key(engine: Engine) -> None:
    with Session(engine) as session:
        ingest_message(session, TOPIC, PAYLOAD, lambda: RECEIVED_S)

    assert archive_keys(engine) == [None] * 5


def test_a_refused_message_is_not_archived(engine: Engine, tmp_path: Path) -> None:
    archive = FileArchive(tmp_path / "archive")
    with Session(engine) as session:
        result = ingest_message(session, "tank/OTHER/records", PAYLOAD, archive=archive)

    assert isinstance(result, Refused)
    assert not archive.root.exists()


def test_a_failed_archive_write_raises_and_stores_nothing(engine: Engine) -> None:
    with Session(engine) as session, pytest.raises(OSError):
        ingest_message(session, TOPIC, PAYLOAD, lambda: RECEIVED_S, FailingArchive())

    assert archive_keys(engine) == []


def test_consumer_passes_the_archive_to_ingest(tmp_path: Path) -> None:
    session = MagicMock()
    factory = MagicMock(return_value=session)
    archive = FileArchive(tmp_path)
    body = '{"topic": "t", "payload": ""}'
    with patch("tankapi.consumer.ingest_message") as ingest:
        _process_message(factory, body, lambda: RECEIVED_S, archive)

    assert ingest.call_args.args[-1] is archive
