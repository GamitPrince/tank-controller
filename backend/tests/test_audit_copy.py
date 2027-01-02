"""The daily copy of the audit trail (S-117, S-198, S-215). moto mocks S3: no AWS call is made."""

import json
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

import boto3
import pytest
from moto import mock_aws
from sqlalchemy import Engine
from sqlalchemy.orm import Session
from test_alarm_history import T, event, store
from test_alarm_thresholds import add as add_row
from test_alarm_thresholds import threshold

import tankapi
from tankapi.audit_copy import copy_finished_days, main
from tankapi.db import (
    AlarmAcknowledgementRow,
    AuditRow,
    ConfigChangeRow,
    CustomerRow,
    PlantRow,
    TankRow,
)

pytestmark = [
    pytest.mark.filterwarnings("ignore::DeprecationWarning:botocore"),
    pytest.mark.postgres,
]

REGION = "ap-south-1"
BUCKET = "audit-bucket"
TODAY = date(2026, 11, 10)
ENTRY = {
    "subject": "staff-1",
    "role": "service",
    "method": "GET",
    "route": "/v1/devices/{device_id}/readings",
    "device_id": "DEV-A",
    "query": '{"signal": "1001"}',
    "status": 200,
}


@pytest.fixture
def s3(monkeypatch: pytest.MonkeyPatch) -> Iterator[Any]:
    """A bucket that keeps every version, as the write-once one does."""
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
        monkeypatch.setenv(name, "testing")
    with mock_aws():
        client = boto3.client("s3", region_name=REGION)
        where = {"LocationConstraint": REGION}
        client.create_bucket(
            Bucket=BUCKET, CreateBucketConfiguration=where, ObjectLockEnabledForBucket=True
        )
        yield client


@pytest.fixture
def add(engine: Engine) -> Callable[..., int]:
    def one(back: int, ms: int = 0, today: date = TODAY) -> int:
        """An entry ``back`` days before ``today``, ``ms`` after its midnight."""
        day = today - timedelta(days=back)
        midnight = datetime(day.year, day.month, day.day, tzinfo=UTC)
        with Session(engine) as db:
            row = AuditRow(at_unix_ms=int(midnight.timestamp()) * 1000 + ms, **ENTRY)
            db.add(row)
            db.commit()
            return row.at_unix_ms

    return one


def keys(s3: Any) -> list[str]:
    return [item["Key"] for item in s3.list_objects_v2(Bucket=BUCKET).get("Contents", [])]


def versions(s3: Any) -> list[bytes]:
    return [
        s3.get_object(Bucket=BUCKET, Key=item["Key"], VersionId=item["VersionId"])["Body"].read()
        for item in s3.list_object_versions(Bucket=BUCKET)["Versions"]
    ]


def test_a_day_is_one_object_with_every_column_of_every_entry(
    s3: Any, engine: Engine, add: Any
) -> None:
    times = [add(1, 86_399_999), add(1), add(1, 5)]
    add(0)

    assert copy_finished_days(engine, s3, BUCKET, TODAY) == []
    assert keys(s3) == ["audit-2026-11-09.jsonl"]
    [body] = versions(s3)
    assert [json.loads(line) for line in body.decode().splitlines()] == [
        {"id": number, "at_unix_ms": at_ms, **ENTRY} for number, at_ms in enumerate(times, 1)
    ]


def test_missed_days_are_made_up(s3: Any, engine: Engine, add: Any) -> None:
    for back in (0, 1, 3, 7, 8):
        add(back)

    assert copy_finished_days(engine, s3, BUCKET, TODAY) == []
    assert keys(s3) == [f"audit-2026-11-{day}.jsonl" for day in ("03", "07", "09")]


def test_the_same_day_again_writes_nothing_and_two_at_once_agree(
    s3: Any, engine: Engine, add: Any
) -> None:
    add(1)
    add(1)

    def run(_: int) -> list[date]:
        return copy_finished_days(engine, s3, BUCKET, TODAY)

    with ThreadPoolExecutor(2) as both:
        assert list(both.map(run, range(2))) == [[], []]
    written = versions(s3)
    assert written == written[:1] * len(written)
    assert run(0) == []
    assert versions(s3) == written


def test_a_day_that_fails_does_not_hold_up_the_others(
    s3: Any, engine: Engine, add: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    for back in (1, 2, 3):
        add(back)
    put = s3.put_object

    def refuse_one(**call: Any) -> None:
        if call["Key"] == "audit-2026-11-08.jsonl":
            raise OSError("no network")
        put(**call)

    monkeypatch.setattr(s3, "put_object", refuse_one)
    assert copy_finished_days(engine, s3, BUCKET, TODAY) == [date(2026, 11, 8)]
    assert keys(s3) == ["audit-2026-11-07.jsonl", "audit-2026-11-09.jsonl"]


def settings(database_url: str) -> dict[str, str]:
    return {
        "TANKAPI_AUDIT_COPY_S3_BUCKET": BUCKET,
        "TANKAPI_AUDIT_COPY_S3_REGION": REGION,
        "TANKAPI_DATABASE_URL": database_url,
    }


def test_the_job_ends_with_an_error_code_when_a_day_fails(
    s3: Any, engine: Engine, add: Any, database_url: str
) -> None:
    add(1, today=datetime.now(UTC).date())
    main(settings(database_url))
    assert len(keys(s3)) == 1

    # A text is exit code 1, and Python prints it.
    with pytest.raises(SystemExit, match="the audit copy failed for 20"):
        main(settings(database_url) | {"TANKAPI_AUDIT_COPY_S3_BUCKET": "no-such-bucket"})


@pytest.mark.parametrize("name", settings(""))
def test_it_does_not_start_without_every_setting(name: str) -> None:
    given = settings("sqlite://")
    with pytest.raises(SystemExit, match=f"cannot start, not set: {name}"):
        main({key: value for key, value in given.items() if key != name})


def test_the_web_app_makes_no_copy() -> None:
    package = Path(tankapi.__file__).parent
    assert "audit_copy" not in (package / "main.py").read_text(encoding="utf-8")


YESTERDAY_MS = int(datetime(2026, 11, 9, tzinfo=UTC).timestamp()) * 1000
CHANGES_KEY = "audit-config-changes-2026-11-09.jsonl"
PERSON = {"subject": "admin-1", "role": "admin", "at_unix_ms": YESTERDAY_MS}
CHANGE = PERSON | {
    "tank_id": 71,
    "kind": "limits",
    "after_row_id": 7,
    "after": '{"max_devices": 5}',
}


@pytest.fixture
def records(engine: Engine) -> Engine:
    """A change of limits and an acknowledgement, both made the day before TODAY."""
    # One add per table: the models have no relationships to order the inserts by.
    add_row(engine, CustomerRow(id=7, name="Example Co"))
    add_row(engine, PlantRow(id=7, customer_id=7, name="Plant A"))
    add_row(engine, TankRow(id=71, plant_id=7, name="Tank 1"))
    add_row(engine, threshold(1, start=T, tank_id=71))
    store(engine, *event(1, T + 10))
    add_row(engine, AlarmAcknowledgementRow(alarm_event_id=1, note="Seen.", **PERSON))
    add_row(engine, ConfigChangeRow(**CHANGE))
    return engine


def copied(s3: Any, key: str) -> list[dict[str, Any]]:
    body = s3.get_object(Bucket=BUCKET, Key=key)["Body"].read().decode()
    return [json.loads(line) for line in body.splitlines()]


def test_settings_changes_and_acknowledgements_are_copied(s3: Any, records: Engine) -> None:
    assert copy_finished_days(records, s3, BUCKET, TODAY) == []
    assert keys(s3) == ["audit-alarm-acknowledgements-2026-11-09.jsonl", CHANGES_KEY]
    [change] = copied(s3, CHANGES_KEY)
    assert change == {"id": 1, "plant_id": None, "before_row_id": None, "before": None} | CHANGE
    [seen] = copied(s3, "audit-alarm-acknowledgements-2026-11-09.jsonl")
    assert seen == {"id": 1, "alarm_event_id": 1, "note": "Seen."} | PERSON


@pytest.mark.parametrize("case", ["row added", "line changed", "line dropped", "row gone"])
def test_a_copy_that_differs_is_reported_and_not_written_again(
    s3: Any, records: Engine, case: str
) -> None:
    assert copy_finished_days(records, s3, BUCKET, TODAY) == []
    [line] = copied(s3, CHANGES_KEY)
    if case == "row added":
        add_row(records, ConfigChangeRow(**CHANGE))
    else:
        altered = {"line changed": [line | {"subject": "other"}], "line dropped": []}
        # A second line stands for a row that the database no longer has.
        lines = altered.get(case, [line, line | {"id": 2}])
        body = "".join(json.dumps(each) + "\n" for each in lines)
        s3.put_object(Bucket=BUCKET, Key=CHANGES_KEY, Body=body)
    before = versions(s3)

    for _ in range(2):  # The next run says the same.
        assert copy_finished_days(records, s3, BUCKET, TODAY) == [date(2026, 11, 9)]
    assert versions(s3) == before


def test_an_empty_column_added_since_the_copy_is_no_difference(s3: Any, records: Engine) -> None:
    assert copy_finished_days(records, s3, BUCKET, TODAY) == []
    [line] = copied(s3, CHANGES_KEY)
    del line["plant_id"]  # As a copy made before migration 0019 would be.
    s3.put_object(Bucket=BUCKET, Key=CHANGES_KEY, Body=json.dumps(line) + "\n")
    assert copy_finished_days(records, s3, BUCKET, TODAY) == []


def test_a_new_copy_is_read_back(s3: Any, records: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    put = s3.put_object
    monkeypatch.setattr(s3, "put_object", lambda **call: put(**call | {"Body": ""}))
    assert copy_finished_days(records, s3, BUCKET, TODAY) == [date(2026, 11, 9)]
