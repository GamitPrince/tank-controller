"""Deleting old readings and scans once the raw archive holds them (S-186, design in S-181).

ADR-0007 decision 5: per-second readings are kept 90 days and dropped only once the raw
archive holds the originals; the per-minute summaries are kept forever. A scan is archived
when it has an archive key: ingest stores the key only after the archive took the message.

- Readings with a known time go after 90 days, a setting. Nothing goes from the time of the
  oldest scan on that has no archive key. On TimescaleDB only whole slices (chunks) go.
- Scans with a known time go after 30 days, longer than a message can wait to be delivered
  again. Scans without one go with their readings 90 days after the day they arrived.
  The count of a device's scans of a day (S-190) goes after the same 30 days.
- Kept longer: a scan with no archive key, one that an alarm event refers to, and each
  device's newest scan and newest scan with a known time, so that a silent device is still
  known and ``stale`` on ``/latest``.

**The minutes.** TimescaleDB deletes a minute when it refreshes it after its readings were
dropped, and a reading dropped before its minute was made leaves none. So the trim refuses a
limit shorter than the refresh period, and counts back from the last successful refresh. For
the same reason never refresh ``reading_minutes`` by hand over dropped readings, and never
make the refresh period longer than what is still stored.

The backend's role never gets DELETE (S-104), so this runs as the owner of the tables, like a
migration: ``TANKAPI_TRIM_DATABASE_URL=... python -m tankapi.trim``. A second run deletes
nothing new, and a run that stopped half way is finished by the next one.
"""

from __future__ import annotations

import logging
import os
import time
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import ColumnElement, Engine, create_engine, delete, exists, func, select, text
from sqlalchemy.orm import Session

from tankapi.db import (
    AlarmEventRow,
    DailyScanCountRow,
    SampleRow,
    ScanRow,
    UntimedReadingRow,
)
from tankapi.raw_archive import day_folder
from tankapi.sample_time import SECONDS_PER_DAY, day_start, range_bound

log = logging.getLogger(__name__)

READINGS_DAYS = 90
SCANS_DAYS = 30
UNTIMED_DAYS = 90
SECONDS_PER_HOUR = 3_600
ENV_DATABASE_URL = "TANKAPI_TRIM_DATABASE_URL"
ENV_READINGS_DAYS = "TANKAPI_TRIM_READINGS_DAYS"

# Taken before any other lock, as a message's own transaction does, so the two cannot block
# each other for good. New scans wait for it, but reading goes on.
HOLD_NEW_SCANS = {
    "postgresql": ("SET LOCAL lock_timeout = '10s'", "LOCK TABLE scan_records IN SHARE MODE"),
    "sqlite": ("BEGIN IMMEDIATE",),
}
HYPERTABLES = "timescaledb_information.hypertables"
# Each policy that refreshes the minutes: when it last succeeded, and how far back it looked.
REFRESHES = text(
    "SELECT extract(epoch FROM finish) AS finish_s, extract(epoch FROM finish - period) AS from_s"
    " FROM (SELECT CAST(j.config ->> 'start_offset' AS interval) AS period,"
    " nullif(s.last_successful_finish, '-infinity') AS finish"
    " FROM timescaledb_information.jobs j LEFT JOIN timescaledb_information.job_stats s"
    " USING (job_id) WHERE j.proc_name = 'policy_refresh_continuous_aggregate'"
    " AND j.hypertable_name = 'reading_minutes') refreshes"
)
DROP_SLICES = text(
    "SELECT count(*) FROM drop_chunks('reading_samples',"
    " older_than => CAST(:before AS timestamptz))"
)


class TrimRefused(RuntimeError):
    """Trimming now could lose a minute; nothing was deleted."""


@dataclass(frozen=True)
class Trimmed:
    """What one run deleted. Readings with a known time are counted as ``slices`` on
    TimescaleDB, and as ``readings`` elsewhere."""

    slices: int
    readings: int
    timed_scans: int
    untimed_scans: int


def trim(engine: Engine, readings_days: int = READINGS_DAYS) -> Trimmed:
    """Delete what is old enough and archived: the readings first, then device by device."""
    if readings_days < 1:
        raise TrimRefused(f"cannot keep readings for {readings_days} days")
    timed = untimed = 0
    with Session(engine) as session:
        with session.begin():
            slices, readings = _trim_readings(session, readings_days)
        for device_id in _devices(session):
            with session.begin():
                deletable = _deletable(session, device_id)
                timed += _trim_timed_scans(session, device_id, deletable)
                untimed += _trim_untimed_scans(session, device_id, deletable)
    result = Trimmed(slices, readings, timed, untimed)
    log.info("trimmed: %s", result)
    return result


def _trim_readings(session: Session, days: int) -> tuple[int, int]:
    """Drop the slices, or delete the rows, that are older than the limit and archived."""
    # An old scan stored between the look for one that is not archived and the deletion
    # would lose its readings.
    for statement in HOLD_NEW_SCANS[session.get_bind().dialect.name]:
        session.execute(text(statement))
    if _on_timescale(session):
        before = range_bound(_archived_limit(session, _refreshed_limit(session, days)))
        return session.scalar(DROP_SLICES, {"before": before}), 0
    limit = _now_s(session) - days * SECONDS_PER_DAY
    before = range_bound(_archived_limit(session, limit))
    return 0, _delete(session, delete(SampleRow).where(SampleRow.t < before))


def _archived_limit(session: Session, limit: int) -> int:
    """``limit``, or the time of the oldest scan that is not archived if that is earlier."""
    oldest = session.execute(
        select(ScanRow.device_id, ScanRow.unix_time_s)
        .where(ScanRow.archive_key.is_(None), ScanRow.unix_time_s.is_not(None))
        .order_by(ScanRow.unix_time_s)
        .limit(1)
    ).first()
    if oldest is None or oldest.unix_time_s >= limit:
        return limit
    log.error(
        "readings from %s on are kept: a scan of device %s is not in the raw archive",
        range_bound(oldest.unix_time_s),
        oldest.device_id,
    )
    return oldest.unix_time_s


def _refreshed_limit(session: Session, days: int) -> int:
    """The limit counted back from the last refresh of the minutes, so none is lost."""
    session.execute(text("SET LOCAL TIME ZONE 'UTC'"))
    limits = []
    for refresh in session.execute(REFRESHES):
        if refresh.finish_s is None or refresh.from_s is None:
            raise TrimRefused("the minutes were never refreshed, or are refreshed without a limit")
        limit = refresh.finish_s - days * SECONDS_PER_DAY
        if limit > refresh.from_s:
            raise TrimRefused(f"the minutes are refreshed further back than {days} days")
        if _now_s(session) - refresh.finish_s > SECONDS_PER_HOUR:
            last = datetime.fromtimestamp(float(refresh.finish_s), UTC)
            log.error("readings are kept longer: the minutes were last refreshed at %s", last)
        # An hour more, for a server whose clock is changed in summer.
        limits.append(int(min(limit, refresh.from_s - SECONDS_PER_HOUR)))
    if not limits:
        raise TrimRefused("no policy refreshes the minutes")
    return min(limits)


def _devices(session: Session) -> Iterator[str]:
    """Every device with a stored scan, one index lookup each."""
    device_id = ""
    while True:
        with session.begin():
            query = select(func.min(ScanRow.device_id)).where(ScanRow.device_id > device_id)
            device_id = session.scalar(query)
        if device_id is None:
            return
        yield device_id


def _deletable(session: Session, device_id: str) -> ColumnElement[bool]:
    """The device's archived scans, without its newest and those with an alarm event."""
    of_device = ScanRow.device_id == device_id
    newest = session.scalar(select(func.max(ScanRow.id)).where(of_device))
    return (
        of_device
        & ScanRow.archive_key.is_not(None)
        & (ScanRow.id != newest)
        & ~exists().where(AlarmEventRow.scan_record_id == ScanRow.id)
    )


def _trim_timed_scans(session: Session, device_id: str, deletable: ColumnElement[bool]) -> int:
    now_s = _now_s(session)
    oldest_day = day_start(now_s - SCANS_DAYS * SECONDS_PER_DAY)
    old_counts = delete(DailyScanCountRow).where(
        DailyScanCountRow.device_id == device_id, DailyScanCountRow.day_start_unix_s < oldest_day
    )
    _delete(session, old_counts)
    # Not from the future: a scan with a wrong clock must not push out the real newest one.
    newest = session.scalar(
        select(func.max(ScanRow.unix_time_s)).where(
            ScanRow.device_id == device_id, ScanRow.unix_time_s <= now_s
        )
    )
    if newest is None:
        return 0
    before = min(newest, now_s - SCANS_DAYS * SECONDS_PER_DAY)
    return _delete(session, delete(ScanRow).where(deletable, ScanRow.unix_time_s < before))


def _trim_untimed_scans(session: Session, device_id: str, deletable: ColumnElement[bool]) -> int:
    """By the day of arrival in the archive key, since such a scan has no time of its own."""
    today = datetime.fromtimestamp(_now_s(session), UTC).date()
    # A whole day more: the scan may have come at the end of its day.
    last_day = today - timedelta(days=UNTIMED_DAYS + 1)
    folder = func.substr(ScanRow.archive_key, 1, len(day_folder(device_id, today)))
    untimed = deletable & ScanRow.unix_time_s.is_(None)
    stored = session.scalars(select(folder).where(untimed).distinct())
    old = [name for name in stored if _is_day_until(name, device_id, last_day)]
    if not old:
        return 0
    scans = select(ScanRow.id).where(untimed, folder.in_(old))
    _delete(session, delete(UntimedReadingRow).where(UntimedReadingRow.scan_record_id.in_(scans)))
    return _delete(session, delete(ScanRow).where(untimed, folder.in_(old)))


def _is_day_until(folder: str, device_id: str, last_day: date) -> bool:
    """Whether ``folder`` is exactly this device's folder of a day not after ``last_day``."""
    try:
        day = datetime.strptime(folder[-len("YYYY/MM/DD/") :], "%Y/%m/%d/").date()
    except ValueError:
        return False
    return day <= last_day and folder == day_folder(device_id, day)


def _delete(session: Session, statement: object) -> int:
    return session.execute(statement.execution_options(synchronize_session=False)).rowcount


def _now_s(session: Session) -> int:
    """The database's own clock, which also times the refresh of the minutes."""
    if session.get_bind().dialect.name == "sqlite":
        return int(time.time())
    return int(session.scalar(select(func.extract("epoch", func.now()))))


def _on_timescale(session: Session) -> bool:
    if session.get_bind().dialect.name != "postgresql":
        return False
    if session.scalar(select(func.to_regclass(HYPERTABLES))) is None:
        return False
    query = text(f"SELECT count(*) FROM {HYPERTABLES} WHERE hypertable_name = 'reading_samples'")
    return bool(session.scalar(query))


def main() -> Trimmed:
    """Trim the database that ``TANKAPI_TRIM_DATABASE_URL`` names, once."""
    logging.basicConfig(level=logging.INFO)
    engine = create_engine(os.environ[ENV_DATABASE_URL])
    try:
        return trim(engine, int(os.environ.get(ENV_READINGS_DAYS) or READINGS_DAYS))
    finally:
        engine.dispose()


if __name__ == "__main__":  # pragma: no cover
    main()
