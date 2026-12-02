"""Daily S3 Object Lock copy of audit entries (S-117).

Tests verify that audit_entries are copied to S3 as JSONL, with idempotence
(a second run for the same day overwrites, resulting in all entries, no duplicates).
Mocks are used for S3 and session; no real AWS access.
"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from tankapi.audit_copy import copy_audit_to_s3, start_audit_copy_scheduler
from tankapi.db import Base

# A fixed date for all tests: 2026-11-01.
TEST_DATE = date(2026, 11, 1)
TEST_DATE_MS = int(datetime.combine(TEST_DATE, datetime.min.time(), tzinfo=UTC).timestamp() * 1000)


@pytest.fixture
def mock_s3_client():
    """Mock boto3 S3 client."""
    return MagicMock()


@pytest.fixture
def test_engine():
    """In-memory SQLite engine for testing."""
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    yield engine
    engine.dispose()


def _add_entry(engine, entry_id: int, offset_ms: int = 1000, **kwargs):
    """Insert a single audit entry for TEST_DATE."""
    from tankapi.db import AuditRow

    defaults = {
        "id": entry_id,
        "at_unix_ms": TEST_DATE_MS + offset_ms,
        "subject": f"user-{entry_id}",
        "role": "service",
        "method": "GET",
        "route": "/v1/devices/{device_id}/readings",
        "device_id": "DEV-A",
        "query": "{}",
        "status": 200,
    }
    defaults.update(kwargs)
    with Session(engine) as db:
        db.add(AuditRow(**defaults))
        db.commit()


def test_copy_audit_to_s3_copies_entries_as_jsonl(test_engine, mock_s3_client):
    """Entries are copied to S3 as JSONL, one entry per line."""
    _add_entry(test_engine, 1, offset_ms=1000, subject="user-1", method="GET", status=200)
    _add_entry(
        test_engine,
        2,
        offset_ms=2000,
        subject="user-2",
        method="POST",
        route="/v1/tanks/{tank_id}/alarms/{event_id}/acknowledgement",
        device_id=None,
        status=201,
    )

    with Session(test_engine) as session:
        rows_copied, s3_key = copy_audit_to_s3(session, mock_s3_client, "test-bucket", TEST_DATE)

    assert rows_copied == 2
    assert s3_key == f"audit-{TEST_DATE.isoformat()}.jsonl"

    mock_s3_client.put_object.assert_called_once()
    call_kwargs = mock_s3_client.put_object.call_args.kwargs
    assert call_kwargs["Bucket"] == "test-bucket"
    assert call_kwargs["Key"] == s3_key

    body = call_kwargs["Body"]
    lines = body.strip().split("\n")
    assert len(lines) == 2

    entry1 = json.loads(lines[0])
    assert entry1["id"] == 1
    assert entry1["subject"] == "user-1"
    assert entry1["method"] == "GET"
    assert entry1["status"] == 200

    entry2 = json.loads(lines[1])
    assert entry2["id"] == 2
    assert entry2["subject"] == "user-2"
    assert entry2["method"] == "POST"
    assert entry2["status"] == 201


def test_copy_audit_to_s3_all_fields_in_jsonl(test_engine, mock_s3_client):
    """Every column of AuditRow is in the JSONL output."""
    _add_entry(
        test_engine,
        1,
        offset_ms=1000,
        subject="staff-abc",
        role="service",
        method="GET",
        route="/v1/devices/{device_id}/readings",
        device_id="DEV-X",
        query='{"signal": 1001}',
        status=404,
    )

    with Session(test_engine) as session:
        rows_copied, s3_key = copy_audit_to_s3(session, mock_s3_client, "test-bucket", TEST_DATE)

    assert rows_copied == 1
    body = mock_s3_client.put_object.call_args.kwargs["Body"]
    entry = json.loads(body.strip())
    expected_keys = {
        "id",
        "at_unix_ms",
        "subject",
        "role",
        "method",
        "route",
        "device_id",
        "query",
        "status",
    }
    assert set(entry) == expected_keys
    assert entry["subject"] == "staff-abc"
    assert entry["query"] == '{"signal": 1001}'
    assert entry["status"] == 404


def test_copy_audit_to_s3_second_run_same_day_overwrites(test_engine, mock_s3_client):
    """Second call same day overwrites, containing all entries, no duplicates."""
    _add_entry(test_engine, 1, offset_ms=1000)

    # First copy.
    with Session(test_engine) as session:
        rows_copied_1, s3_key_1 = copy_audit_to_s3(
            session, mock_s3_client, "test-bucket", TEST_DATE
        )

    assert rows_copied_1 == 1
    assert mock_s3_client.put_object.call_count == 1

    # Add a second entry.
    _add_entry(test_engine, 2, offset_ms=2000)
    mock_s3_client.reset_mock()

    # Second copy same day.
    with Session(test_engine) as session:
        rows_copied_2, s3_key_2 = copy_audit_to_s3(
            session, mock_s3_client, "test-bucket", TEST_DATE
        )

    assert rows_copied_2 == 2
    assert s3_key_1 == s3_key_2  # Same key; S3 versioning keeps both.
    assert mock_s3_client.put_object.call_count == 1

    body = mock_s3_client.put_object.call_args.kwargs["Body"]
    lines = body.strip().split("\n")
    assert len(lines) == 2  # Both entries, no duplicates.
    ids = {json.loads(line)["id"] for line in lines}
    assert ids == {1, 2}


def test_copy_audit_to_s3_handles_no_entries(test_engine, mock_s3_client):
    """No entries returns (0, '')."""
    with Session(test_engine) as session:
        rows_copied, s3_key = copy_audit_to_s3(session, mock_s3_client, "test-bucket", TEST_DATE)

    assert rows_copied == 0
    assert s3_key == ""
    mock_s3_client.put_object.assert_not_called()


def test_copy_audit_to_s3_handles_s3_error(test_engine, mock_s3_client):
    """S3 errors are logged and return (0, '')."""
    _add_entry(test_engine, 1, offset_ms=1000)
    mock_s3_client.put_object.side_effect = Exception("Access denied")

    with Session(test_engine) as session:
        rows_copied, s3_key = copy_audit_to_s3(session, mock_s3_client, "test-bucket", TEST_DATE)

    assert rows_copied == 0
    assert s3_key == ""


def test_copy_audit_to_s3_excludes_other_dates(test_engine, mock_s3_client):
    """Entries from other dates are not included."""
    # Entry on TEST_DATE.
    _add_entry(test_engine, 1, offset_ms=1000)
    # Entry on TEST_DATE + 1.
    next_day_ms = TEST_DATE_MS + 86_400_000 + 1000
    _add_entry(test_engine, 2, offset_ms=0, at_unix_ms=next_day_ms)

    with Session(test_engine) as session:
        rows_copied, s3_key = copy_audit_to_s3(session, mock_s3_client, "test-bucket", TEST_DATE)

    assert rows_copied == 1
    body = mock_s3_client.put_object.call_args.kwargs["Body"]
    lines = body.strip().split("\n")
    entry = json.loads(lines[0])
    assert entry["id"] == 1


def test_start_audit_copy_scheduler_creates_scheduler():
    """Scheduler is created with the correct schedule."""
    mock_engine = MagicMock()
    mock_s3_client = MagicMock()

    with patch("tankapi.audit_copy.BackgroundScheduler") as mock_scheduler_class:
        mock_instance = MagicMock()
        mock_scheduler_class.return_value = mock_instance

        start_audit_copy_scheduler(mock_engine, mock_s3_client, "test-bucket", schedule_hour=3)

        mock_scheduler_class.assert_called_once()
        mock_instance.add_job.assert_called_once()
        mock_instance.start.assert_called_once()

        job_call = mock_instance.add_job.call_args
        assert job_call.kwargs["hour"] == 3
        assert job_call.kwargs["id"] == "audit_copy"
        assert job_call.args[1] == "cron"
