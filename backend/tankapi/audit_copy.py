"""The daily copy of the audit trail to a write-once S3 bucket (S-117, S-198, S-215).

ADR-0008 decision 4: the audit trail is an append-only table and a daily write-once copy.
``python -m tankapi.audit_copy`` writes one object per UTC day and table, with one row per line:
our staff's requests (``audit-<date>.jsonl``), changes of settings, claims and limits
(``audit-config-changes-<date>.jsonl``) and alarm acknowledgements
(``audit-alarm-acknowledgements-<date>.jsonl``).

- **Each run covers the last 7 finished days,** so a day on which nothing ran is made up.
- **A copy is read back and compared with the database:** one that is there already before
  anything is written, a new one right after writing. The rows never change, so a difference
  means that one was changed or removed. The day is then reported and **not written again**:
  the bucket keeps every version, and the next run compares with the latest one.
- **A day that fails does not hold up the others,** and the job then ends with an error code.
"""

from __future__ import annotations

import json
import logging
import os
from collections.abc import Mapping
from datetime import UTC, date, datetime, timedelta
from typing import Any

import boto3
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from tankapi.db import AlarmAcknowledgementRow, AuditRow, ConfigChangeRow
from tankapi.sample_time import SECONDS_PER_DAY
from tankapi.session import DATABASE_URL_VARIABLE, make_engine

log = logging.getLogger(__name__)

DAYS = 7
MS_PER_DAY = SECONDS_PER_DAY * 1000
ENV_BUCKET = "TANKAPI_AUDIT_COPY_S3_BUCKET"
ENV_REGION = "TANKAPI_AUDIT_COPY_S3_REGION"
# The start of each object's name and its table. All begin with "audit-", as the job's right does.
TABLES: dict[str, type[AuditRow] | type[ConfigChangeRow] | type[AlarmAcknowledgementRow]] = {
    "audit": AuditRow,
    "audit-config-changes": ConfigChangeRow,
    "audit-alarm-acknowledgements": AlarmAcknowledgementRow,
}


class CopyMismatchError(Exception):
    """A copy in the bucket does not hold the same rows as the database."""


def _rows_of_day(session: Session, table: Any, day: date) -> list[dict[str, Any]]:
    start_ms = int(datetime(day.year, day.month, day.day, tzinfo=UTC).timestamp()) * 1000
    of_day = (table.at_unix_ms >= start_ms) & (table.at_unix_ms < start_ms + MS_PER_DAY)
    # In a fixed order, so that the same day always gives the same lines.
    rows = session.scalars(select(table).where(of_day).order_by(table.id)).all()
    return [{c.key: getattr(row, c.key) for c in table.__table__.columns} for row in rows]


def _read_copy(s3_client: Any, bucket: str, key: str) -> list[dict[str, Any]] | None:
    try:
        body = s3_client.get_object(Bucket=bucket, Key=key)["Body"].read()
    except s3_client.exceptions.NoSuchKey:
        return None
    return [json.loads(line) for line in body.decode().splitlines()]


def _same_rows(copy: list[dict[str, Any]], rows: list[dict[str, Any]]) -> bool:
    """A column added to a table after a copy was made is no difference while it is empty."""
    return len(copy) == len(rows) and all(
        line == {name: value for name, value in row.items() if value is not None or name in line}
        for line, row in zip(copy, rows, strict=True)
    )


def copy_day(session: Session, s3_client: Any, bucket: str, name: str, day: date) -> None:
    """Make one table's copy of one UTC day, or check the one that is there. A day without
    rows gets no object."""
    rows = _rows_of_day(session, TABLES[name], day)
    key = f"{name}-{day.isoformat()}.jsonl"
    copy = _read_copy(s3_client, bucket, key)
    if copy is None:
        if rows:
            body = "".join(json.dumps(row) + "\n" for row in rows)
            s3_client.put_object(Bucket=bucket, Key=key, Body=body)
            copy = _read_copy(s3_client, bucket, key)
        else:
            copy = []
    if copy is None or not _same_rows(copy, rows):
        raise CopyMismatchError(f"{key} does not match the database")
    log.info("%s: %d rows, the copy matches", key, len(rows))


def copy_finished_days(engine: Engine, s3_client: Any, bucket: str, today: date) -> list[date]:
    """Copy and check the last finished days, each table on its own, and return the failed days."""
    failed = []
    for back in range(DAYS, 0, -1):
        day = today - timedelta(days=back)
        for name in TABLES:
            try:
                with Session(engine) as session:
                    copy_day(session, s3_client, bucket, name, day)
            except Exception:
                log.exception("%s of %s was not copied or does not match", name, day)
                failed.append(day)
    return list(dict.fromkeys(failed))


def main(environ: Mapping[str, str] = os.environ) -> None:
    """Copy once, with the environment's settings; none has a default."""
    logging.basicConfig(level=logging.INFO)
    required = (ENV_BUCKET, ENV_REGION, DATABASE_URL_VARIABLE)
    if missing := [name for name in required if not environ.get(name)]:
        raise SystemExit(f"the audit copy cannot start, not set: {', '.join(missing)}")
    s3_client = boto3.client("s3", region_name=environ[ENV_REGION])
    engine = make_engine(environ[DATABASE_URL_VARIABLE], connections=1)
    try:
        today = datetime.now(UTC).date()
        failed = copy_finished_days(engine, s3_client, environ[ENV_BUCKET], today)
    finally:
        engine.dispose()
    if failed:
        raise SystemExit(f"the audit copy failed for {', '.join(map(str, failed))}")


if __name__ == "__main__":  # pragma: no cover
    main()
