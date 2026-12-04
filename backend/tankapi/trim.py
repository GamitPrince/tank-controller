"""Trimming ``readings`` after 90 days, once the raw archive holds the originals (S-124).

ADR-0007 decision 5: per-second readings are kept 90 days, and dropped only
after the raw archive holds the original messages. :func:`trim_readings`
deletes the ``readings`` rows of time-known scans older than ``keep_days`` whose
``archive_key`` is set. A scan without a key (stored before S-124, or with no
archive configured) or without a known time keeps its readings forever.

``scan_records`` stay: ``alarm_events`` refer to them (S-100 [Confirm] 2), and
``gap_records``, ``reading_samples`` (TimescaleDB's own policy) and
``reading_minutes`` are not touched. A second run deletes nothing new.

The backend role never gets DELETE (S-104), so this runs as the table owner,
like a migration: ``TANKAPI_TRIM_DATABASE_URL=... python -m tankapi.trim``.
"""

from __future__ import annotations

import logging
import os
import time

from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session

from tankapi.db import ReadingRow, ScanRow

log = logging.getLogger(__name__)

KEEP_DAYS = 90
SECONDS_PER_DAY = 86_400
ENV_DATABASE_URL = "TANKAPI_TRIM_DATABASE_URL"


def trim_readings(session: Session, now_s: float, keep_days: int = KEEP_DAYS) -> int:
    """Delete the archived readings older than ``keep_days`` before ``now_s``; return the count.

    The session must have no transaction open: this begins one and commits it.
    """
    cutoff_s = int(now_s) - keep_days * SECONDS_PER_DAY
    trimmable = select(ScanRow.id).where(
        ScanRow.time_known.is_(True),
        ScanRow.unix_time_s < cutoff_s,
        ScanRow.archive_key.is_not(None),
    )
    with session.begin():
        result = session.execute(
            delete(ReadingRow)
            .where(ReadingRow.scan_record_id.in_(trimmable))
            .execution_options(synchronize_session=False)
        )
    log.info("trimmed %d readings older than %d days", result.rowcount, keep_days)
    return result.rowcount


def main() -> int:
    """Trim once against ``TANKAPI_TRIM_DATABASE_URL``; return the count."""
    logging.basicConfig(level=logging.INFO)
    engine = create_engine(os.environ[ENV_DATABASE_URL])
    try:
        with Session(engine) as session:
            return trim_readings(session, time.time())
    finally:
        engine.dispose()


if __name__ == "__main__":  # pragma: no cover
    main()
