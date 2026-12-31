"""Storing the records of one decoded MQTT message (S-070).

:func:`store_message` writes what :func:`tankapi.records.decode_message`
returned for one message, in one transaction: every new record of the message,
or, if any write fails, none of them. MQTT QoS 1 delivers at least once and the
device replays its backlog after an outage (ADR-0004 decisions 7 and 8), so a
record that is already stored is normal traffic. It is skipped, never
overwritten and never an error.

- A scan record is already stored when its device, boot ID and sequence are
  (the unique key of ``scan_records``, S-068).
- A gap record is already stored when a stored gap matches it in every field.
  ``[Confirm]`` Every dropped scan is counted in exactly one gap (S-040), so two
  different gaps cannot agree in all of them; a gap carried forward keeps its
  ``first`` mark but not its ``last`` or ``lost``, so it is stored.

Each reading of a new scan goes to exactly one table (S-184): ``reading_samples`` when the
scan's time is known, ``untimed_readings`` when it is not. A skipped scan adds none. The trim
deletes scans before their readings (S-186), so a scan delivered again after that is new, and
those of its readings that are still stored are skipped one by one.

The new scans with a known time are also added to their device's count of that day (S-190), in
the same transaction, so the count and the scans cannot differ.

Exactly what was decoded is stored: the device's own uptime and time, never the
time of arrival, and a faulted reading without a value. Nothing is added
between records; a gap stays a gap (S-040).
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Sequence
from dataclasses import dataclass

from sqlalchemy import ColumnElement, insert, select
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.orm import Session

from tankapi.db import DailyScanCountRow, GapRow, SampleRow, ScanRow, UntimedReadingRow
from tankapi.records import GapRecord, Message, ScanRecord
from tankapi.sample_time import day_start


@dataclass(frozen=True)
class StoredScan:
    """A scan this message added: its row in ``scan_records`` and what was decoded."""

    id: int
    record: ScanRecord


# Only these two have ON CONFLICT, each in a form of its own.
INSERT_NEW = {"postgresql": postgresql.insert, "sqlite": sqlite.insert}

NewScans = Callable[[Session, Sequence[StoredScan]], object]


@dataclass(frozen=True)
class StoreResult:
    """How many records of a message were written, and how many were already stored."""

    stored: int
    skipped: int


def store_message(
    session: Session,
    records: Sequence[Message],
    then: NewScans | None = None,
    archive_key: str | None = None,
) -> StoreResult:
    """Write the records of one message, oldest first, skipping those already stored.

    The session must have no transaction open: this function begins one and
    commits it, or rolls it back and re-raises if any write fails. ``then`` is
    called in the same transaction with the scans that were new (S-090), so
    what it writes is committed with them or not at all. ``archive_key`` is the
    message's raw archive key (S-124), stored on each new scan.
    """
    new_scans: list[tuple[ScanRow, ScanRecord]] = []
    stored = 0
    with session.begin():
        for record in records:
            # The session flushes before each lookup, so a duplicate inside the
            # same message is found as well as one stored earlier.
            if _already_stored(session, record):
                continue
            row = _row(record)
            session.add(row)
            if isinstance(record, ScanRecord):
                row.archive_key = archive_key
                new_scans.append((row, record))
            stored += 1
        if new_scans:
            # The scans need their row numbers first.
            session.flush()
            added = [StoredScan(row.id, record) for row, record in new_scans]
            _add_readings(session, added)
            if then is not None:
                then(session, added)
            # Last, because messages of the same device wait here for each other.
            _count_scans(session, added)
    return StoreResult(stored=stored, skipped=len(records) - stored)


def _add_readings(session: Session, scans: Sequence[StoredScan]) -> None:
    timed: list[dict[str, object]] = []
    untimed: list[dict[str, object]] = []
    for scan in scans:
        if scan.record.time_known:
            timed += SampleRow.for_scan(scan.record)
        else:
            untimed += UntimedReadingRow.for_scan(scan.id, scan.record)
    # Into the tables, not the models: the ORM would leave out each empty value and so split
    # the rows into dozens of statements.
    if timed:
        insert_new = INSERT_NEW[session.get_bind().dialect.name]
        session.execute(insert_new(SampleRow.__table__).on_conflict_do_nothing(), timed)
    if untimed:
        session.execute(insert(UntimedReadingRow.__table__), untimed)


def _count_scans(session: Session, scans: Sequence[StoredScan]) -> None:
    per_day = Counter(
        (scan.record.device_id, day_start(scan.record.unix_time_s))
        for scan in scans
        if scan.record.unix_time_s is not None
    )
    if not per_day:
        return
    counts = INSERT_NEW[session.get_bind().dialect.name](DailyScanCountRow.__table__)
    add = counts.on_conflict_do_update(
        index_elements=["device_id", "day_start_unix_s"],
        set_={"scans": DailyScanCountRow.scans + counts.excluded.scans},
    )
    # Always in the same order, so that two messages cannot block each other for good.
    rows = [
        {"device_id": device_id, "day_start_unix_s": day, "scans": scans}
        for (device_id, day), scans in sorted(per_day.items())
    ]
    session.execute(add, rows)


def _row(record: Message) -> ScanRow | GapRow:
    if isinstance(record, ScanRecord):
        return ScanRow.from_record(record)
    return GapRow.from_record(record)


def _already_stored(session: Session, record: Message) -> bool:
    if isinstance(record, ScanRecord):
        query = select(ScanRow.id).where(
            ScanRow.device_id == record.device_id,
            ScanRow.boot_id == record.boot_id,
            ScanRow.sequence == record.sequence,
        )
    else:
        query = select(GapRow.id).where(*_same_gap(record))
    return session.scalars(query.limit(1)).first() is not None


def _same_gap(record: GapRecord) -> list[ColumnElement[bool]]:
    """Every column of the gap equal; a missing Unix time compares as IS NULL."""
    candidate = GapRow.from_record(record)
    columns = (column for column in GapRow.__table__.columns if not column.primary_key)
    return [column == getattr(candidate, column.key) for column in columns]
