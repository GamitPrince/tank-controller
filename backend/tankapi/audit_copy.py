"""The daily copy of the audit trail to a write-once S3 bucket (S-117), its own job since S-198.

ADR-0008 decision 4: the audit trail is an append-only table and a daily write-once copy.
``python -m tankapi.audit_copy`` writes one object per UTC day, ``audit-<date>.jsonl``, with
one entry of ``audit_entries`` per line.

- **Each run copies the last 7 finished days,** so a day on which nothing ran is made up.
- **The same day again is harmless.** The entries never change, so the object gets a second
  version with the same bytes. The bucket keeps every version and lets nobody delete one before
  its time, so a later run, or a second one at the same time, can neither damage nor replace a
  copy. The job only needs the right to add objects.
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

from tankapi.db import AuditRow
from tankapi.sample_time import SECONDS_PER_DAY
from tankapi.session import DATABASE_URL_VARIABLE, make_engine

log = logging.getLogger(__name__)

DAYS = 7
MS_PER_DAY = SECONDS_PER_DAY * 1000
ENV_BUCKET = "TANKAPI_AUDIT_COPY_S3_BUCKET"
ENV_REGION = "TANKAPI_AUDIT_COPY_S3_REGION"
COLUMNS = [column.key for column in AuditRow.__table__.columns]


def copy_day(session: Session, s3_client: Any, bucket: str, day: date) -> int:
    """Copy the entries of one UTC day and return how many; a day without any gets no object."""
    start_ms = int(datetime(day.year, day.month, day.day, tzinfo=UTC).timestamp()) * 1000
    of_day = (AuditRow.at_unix_ms >= start_ms) & (AuditRow.at_unix_ms < start_ms + MS_PER_DAY)
    # In a fixed order, so that the same day always gives the same bytes.
    rows = session.scalars(select(AuditRow).where(of_day).order_by(AuditRow.id)).all()
    if rows:
        lines = [json.dumps({name: getattr(row, name) for name in COLUMNS}) for row in rows]
        body = "\n".join(lines) + "\n"
        s3_client.put_object(Bucket=bucket, Key=f"audit-{day.isoformat()}.jsonl", Body=body)
    log.info("%d audit entries of %s copied", len(rows), day)
    return len(rows)


def copy_finished_days(engine: Engine, s3_client: Any, bucket: str, today: date) -> list[date]:
    """Copy the last finished days, each on its own, and return the ones that failed."""
    failed = []
    for back in range(DAYS, 0, -1):
        day = today - timedelta(days=back)
        try:
            with Session(engine) as session:
                copy_day(session, s3_client, bucket, day)
        except Exception:
            log.exception("the audit entries of %s were not copied", day)
            failed.append(day)
    return failed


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
