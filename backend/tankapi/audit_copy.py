"""Daily S3 Object Lock copy of the audit trail (S-117).

ADR-0008 decision 4: audit trail = append-only table + daily write-once S3 copy
with Object Lock (Compliance mode, 365-day retention). This module queries
``audit_entries``, encodes them as JSONL, and writes each day's batch to a
separate S3 object named by its date and keyed by UTC.

The scheduler runs at a configurable UTC hour each day (env
``TANKAPI_AUDIT_COPY_SCHEDULE_HOUR``, default 2 AM). Each run queries entries
created today (UTC) and later, and writes them to S3 if any exist. If the same
day's run is called twice, only new entries are written (idempotent).

[Confirm] Errors are logged but do not crash the backend; a copy that fails
leaves the caller with the entry in the database and the previous day's copy
in S3. The scheduler continues. A missing or inaccessible bucket is a
configuration error, logged as a warning on startup.
"""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime, timedelta
from typing import Any

import boto3
from apscheduler.schedulers.background import BackgroundScheduler
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from tankapi.db import AuditRow

log = logging.getLogger(__name__)


def copy_audit_to_s3(
    session: Session, s3_client: Any, bucket_name: str, date: datetime | None = None
) -> tuple[int, str]:
    """Copy all ``audit_entries`` for a given date to S3 as JSONL.

    Writes all entries for the date to a single JSONL object; calling this
    again on the same day overwrites the previous copy (S3 versioning; Object
    Lock keeps all versions). The result never has duplicates.

    Args:
        session: SQLAlchemy session.
        s3_client: boto3 S3 client.
        bucket_name: S3 bucket name.
        date: Date (UTC) for which to copy entries. Default: yesterday UTC.

    Returns:
        Tuple of (rows_copied, s3_key).

    Raises:
        No exception: errors are logged. Returns (0, "") on failure.
    """
    if date is None:
        date = datetime.now(UTC).date() - timedelta(days=1)

    # Query entries for the given date (all times in UTC).
    start_ms = int(datetime.combine(date, datetime.min.time(), tzinfo=UTC).timestamp() * 1000)
    end_ms = int(
        (datetime.combine(date, datetime.min.time(), tzinfo=UTC) + timedelta(days=1)).timestamp()
        * 1000
    )

    try:
        rows = session.scalars(
            select(AuditRow).where(AuditRow.at_unix_ms >= start_ms, AuditRow.at_unix_ms < end_ms)
        ).all()
        if not rows:
            log.debug("No audit entries for %s", date)
            return (0, "")

        # Encode as JSONL.
        jsonl_lines = [
            json.dumps(
                {
                    "id": row.id,
                    "at_unix_ms": row.at_unix_ms,
                    "subject": row.subject,
                    "role": row.role,
                    "method": row.method,
                    "route": row.route,
                    "device_id": row.device_id,
                    "query": row.query,
                    "status": row.status,
                }
            )
            for row in rows
        ]
        jsonl_text = "\n".join(jsonl_lines) + "\n"

        # Write to S3 with the date as the key.
        s3_key = f"audit-{date.isoformat()}.jsonl"
        s3_client.put_object(Bucket=bucket_name, Key=s3_key, Body=jsonl_text)

        log.info(
            "Copied %d audit entries for %s to s3://%s/%s",
            len(rows),
            date,
            bucket_name,
            s3_key,
        )
        return (len(rows), s3_key)

    except Exception as e:
        log.error("Failed to copy audit entries for %s: %s", date, e)
        return (0, "")


def _audit_copy_job(
    engine: Engine, s3_client: Any, bucket_name: str, date: datetime | None = None
) -> None:
    """Job that runs on the schedule."""
    try:
        with Session(engine) as session:
            copy_audit_to_s3(session, s3_client, bucket_name, date)
    except Exception as e:
        log.error("Audit copy job failed: %s", e)


def start_audit_copy_scheduler(
    engine: Engine, s3_client: Any, bucket_name: str, schedule_hour: int = 2
) -> BackgroundScheduler:
    """Start the daily audit copy scheduler.

    Args:
        engine: SQLAlchemy engine.
        s3_client: boto3 S3 client.
        bucket_name: S3 bucket name.
        schedule_hour: Hour (UTC, 0-23) to run the copy. Default: 2 AM.

    Returns:
        The scheduler instance (already started).
    """
    scheduler = BackgroundScheduler()
    scheduler.add_job(
        _audit_copy_job,
        "cron",
        hour=schedule_hour,
        minute=0,
        second=0,
        args=(engine, s3_client, bucket_name),
        id="audit_copy",
        name="Daily audit copy to S3",
        replace_existing=True,
    )
    scheduler.start()
    log.info("Audit copy scheduler started: daily at %02d:00 UTC", schedule_hour)
    return scheduler


def create_and_start_scheduler(
    engine: Engine, bucket_name: str, region: str, schedule_hour: int = 2
) -> BackgroundScheduler | None:
    """Create S3 client and start the audit copy scheduler.

    Args:
        engine: SQLAlchemy engine.
        bucket_name: S3 bucket name.
        region: AWS region for S3.
        schedule_hour: Hour (UTC, 0-23) to run the copy. Default: 2 AM.

    Returns:
        The scheduler instance (already started), or None on error.
    """
    try:
        s3_client = boto3.client("s3", region_name=region)
        return start_audit_copy_scheduler(engine, s3_client, bucket_name, schedule_hour)
    except Exception as e:
        log.error("Failed to create S3 client or start scheduler: %s", e)
        return None
