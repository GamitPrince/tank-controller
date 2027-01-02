"""Measures the size and speed of the backend's database with simulator data (S-179).

``python -m bench.tiger_measure <step>`` works on the database that
``TANKAPI_DATABASE_URL`` names, already migrated. The steps are ``load`` (batches through
``ingest_message``), ``fill`` (copies of a loaded stretch, moved back in time), ``sizes``,
``one-table``, ``compress`` and ``queries``; ``README.md`` gives the order.

Every device it makes is named ``BENCH-...``. A database that holds a device or a
customer of any other name is refused, so it never touches data it did not make.
"""

from __future__ import annotations

import argparse
import os
import statistics
import time
from collections.abc import Callable, Iterable, Sequence
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path

import cbor2
from sqlalchemy import Engine, create_engine, event, select, text
from sqlalchemy.orm import Session

from tankapi import alarm_history, latest, limits, liveness, reading_minutes, readings
from tankapi.auth import Caller, Role
from tankapi.db import AssignmentRow, CustomerRow, DeviceRow, PlantRow, ScanRow, TankRow
from tankapi.ingest import Accepted, ingest_message
from tankapi.session import DATABASE_URL_VARIABLE

PREFIX = "BENCH-"
# The simulator adds four health signals that the FRDM does not send yet.
FIRST_HEALTH_SIGNAL = 9000
RADAR = 1001
SECONDS_PER_DAY, SECONDS_PER_HOUR = 86_400, 3_600
HOURS_PER_DAY = 24
# Copies get sequences far above the loaded ones, so no two scans share a key.
SEQUENCE_STEP = 10_000_000
REPEATS = 50
SERVICE = Caller(subject="bench", role=Role.SERVICE, customer_id=None, limit=None)
STORED_TABLES = ("scan_records", "reading_samples", "untimed_readings", "reading_minutes")
SEGMENTS = "timescaledb.segmentby = 'device_id, signal_id'"


class NotOurs(RuntimeError):
    """The database holds something this script did not make."""


class NoArchive:
    """Stands in for the raw archive, so that scans carry an archive key as in production."""

    def put(self, key: str, payload: bytes) -> None:
        """Keep nothing: only the database is measured."""


def check_ours(session: Session) -> None:
    """Raise unless every customer, device and stored scan is this script's own."""
    for column in (CustomerRow.name, DeviceRow.device_id, ScanRow.device_id):
        other = session.scalar(select(column).where(~column.startswith(PREFIX)).limit(1))
        if other is not None:
            raise NotOurs(f"{column} holds a name that does not start with {PREFIX}")
    session.rollback()


def plant_batches(lines: Iterable[str], device_id: str) -> list[bytes]:
    """The simulator's batches as this device's, with the signals that the FRDM sends."""
    batches = []
    for line in lines:
        records = cbor2.loads(bytes.fromhex(line))
        for record in records:
            record["dev"] = device_id
            if "r" in record:
                record["r"] = [r for r in record["r"] if r["id"] < FIRST_HEALTH_SIGNAL]
        batches.append(cbor2.dumps(records))
    return batches


def register(session: Session, device_id: str) -> int:
    """Give the device its own customer, plant and tank, once; return the tank's ID."""
    assigned = select(AssignmentRow.tank_id).where(AssignmentRow.device_id == device_id)
    tank_id = session.scalar(assigned)
    if tank_id is None:
        customer = CustomerRow(name=device_id)
        session.add_all([customer, DeviceRow(device_id=device_id)])
        session.flush()
        plant = PlantRow(customer_id=customer.id, name="plant")
        session.add(plant)
        session.flush()
        tank = TankRow(plant_id=plant.id, name="tank")
        session.add(tank)
        session.flush()
        session.add(AssignmentRow(device_id=device_id, tank_id=tank.id, valid_from_unix_s=0))
        tank_id = tank.id
    session.commit()
    return tank_id


def load_device(engine: Engine, device_id: str, batches: Sequence[bytes]) -> int:
    """Store one device's batches through ``ingest_message``; return the records stored."""
    stored = 0
    with Session(engine) as session:
        for payload in batches:
            topic = f"tank/{device_id}/records"
            result = ingest_message(session, topic, payload, archive=NoArchive())
            if not isinstance(result, Accepted):
                raise RuntimeError(f"a batch was refused: {result.reason}")
            stored += result.stored
    return stored


def load(engine: Engine, lines: Sequence[str], devices: Sequence[str]) -> dict[str, float]:
    """Load the same batches for each device, one connection each, and time it."""
    with Session(engine) as session:
        for device_id in devices:
            register(session, device_id)
    calls = _count_statements(engine)
    work = [(device_id, plant_batches(lines, device_id)) for device_id in devices]
    start = time.perf_counter()
    with ThreadPoolExecutor(len(devices)) as threads:
        stored = sum(threads.map(lambda job: load_device(engine, *job), work))
    seconds = time.perf_counter() - start
    messages = sum(len(batches) for _, batches in work)
    return {
        "connections": len(devices),
        "messages": messages,
        "stored_records": stored,
        "messages_per_s": messages / seconds,
        "ms_per_message": 1000 * seconds * len(devices) / messages,
        "database_calls_per_message": calls[0] / messages,
        "round_trip_ms": round_trip_ms(engine),
    }


def _count_statements(engine: Engine) -> list[int]:
    calls = [0]

    @event.listens_for(engine, "before_cursor_execute")
    def count(*_: object) -> None:
        calls[0] += 1

    return calls


def round_trip_ms(engine: Engine) -> float:
    """The typical time of an empty question, which is almost only the network."""
    with engine.connect() as db:
        return _timed(lambda: db.execute(text("SELECT 1")))["median_ms"]


def fill(engine: Engine, device_id: str, copies: int, noise: int, scans_only: bool) -> int:
    """Copy the device's loaded hour ``copies`` times, each an hour older; return the scans made.

    ``noise`` is the largest random change of a value, in stored units.
    """
    with engine.begin() as db:
        source = db.execute(
            text(
                "SELECT min(id) AS first, max(id) AS last, count(*) AS scans,"
                " to_timestamp(min(unix_time_s)) AS start, to_timestamp(max(unix_time_s)) AS until"
                " FROM scan_records"
                " WHERE device_id = :d AND sequence < :step"
            ),
            {"d": device_id, "step": SEQUENCE_STEP},
        ).one()
        done = text("SELECT max(sequence) / :step FROM scan_records WHERE device_id = :d")
        first_copy = db.scalar(done, {"d": device_id, "step": SEQUENCE_STEP}) + 1
        top = db.scalar(text("SELECT max(id) FROM scan_records"))
        span = source.last - source.first + 1
        values = {
            "d": device_id,
            "first": source.first,
            "last": source.last,
            "start": source.start,
            "until": source.until,
            "from_copy": first_copy,
            "to_copy": first_copy + copies - 1,
            "shift": top + 1 - source.first - first_copy * span,
            "span": span,
            "step": SEQUENCE_STEP,
            "noise": noise,
        }
        for statement in FILL_SCANS if scans_only else FILL_SCANS + FILL_VALUES:
            db.execute(text(statement), values)
        db.execute(text("SELECT setval('scan_records_id_seq', max(id)) FROM scan_records"))
    return source.scans * copies


COPIES = " CROSS JOIN generate_series(CAST(:from_copy AS bigint), :to_copy) AS k"
NEW_ID = "s.id + :shift + k * :span"
OF_SOURCE = " WHERE s.device_id = :d AND s.id BETWEEN :first AND :last AND s.sequence < :step"
FILL_SCANS = [
    "INSERT INTO scan_records (id, device_id, signal_list_version, boot_id, sequence, uptime_ms,"
    f" time_known, unix_time_s, archive_key) SELECT {NEW_ID}, s.device_id, s.signal_list_version,"
    " s.boot_id, s.sequence + k * :step, s.uptime_ms, s.time_known, s.unix_time_s - k * 3600,"
    f" s.archive_key FROM scan_records s{COPIES}{OF_SOURCE} ORDER BY k DESC, s.id"
]
NOISY_VALUE = "r.value_int + round((random() * 2 - 1) * :noise)::bigint"
FILL_VALUES = [
    "INSERT INTO untimed_readings (scan_record_id, position, signal_id, quality, age_ms,"
    f" value_int, value_bool) SELECT {NEW_ID}, r.position, r.signal_id, r.quality, r.age_ms,"
    f" {NOISY_VALUE}, r.value_bool FROM scan_records s"
    f" JOIN untimed_readings r ON r.scan_record_id = s.id{COPIES}{OF_SOURCE}",
    "INSERT INTO reading_samples (device_id, signal_id, t, sequence, boot_id, position,"
    " signal_list_version, quality, age_ms, value_int, value_bool) SELECT r.device_id,"
    " r.signal_id, r.t - k * INTERVAL '1 hour', r.sequence + k * :step, r.boot_id, r.position,"
    f" r.signal_list_version, r.quality, r.age_ms, {NOISY_VALUE}, r.value_bool"
    f" FROM reading_samples r{COPIES} WHERE r.device_id = :d AND r.sequence < :step"
    # The time spares TimescaleDB from unpacking every older slice.
    " AND r.t BETWEEN :start AND :until",
]


def fill_packed(engine: Engine, device_id: str, copies: int, noise: int) -> int:
    """``fill`` a day at a time and compress after each, so that many days fit on the disk."""
    made = 0
    for start in range(0, copies, HOURS_PER_DAY):
        made += fill(engine, device_id, min(HOURS_PER_DAY, copies - start), noise, False)
        refresh_minutes(engine)
        compress(engine)
    _rebuild_indexes(engine)
    return made


def _rebuild_indexes(engine: Engine) -> None:
    """Free the empty index pages of a slice that was filled and compressed in two halves.
    The database's own policy does that (S-187); ``compress_chunk`` alone does not."""
    with engine.execution_options(isolation_level="AUTOCOMMIT").connect() as db:
        for name in ("reading_samples", "reading_minutes"):
            for chunk in db.scalars(text(f"SELECT show_chunks('{name}')::text")).all():
                db.execute(text(f"REINDEX TABLE {chunk}"))


def refresh_minutes(engine: Engine) -> None:
    """Make the minutes of every reading there is, also those older than the policy looks at."""
    with engine.execution_options(isolation_level="AUTOCOMMIT").connect() as db:
        db.execute(text("CALL refresh_continuous_aggregate('reading_minutes', NULL, NULL)"))


def sizes(engine: Engine) -> list[dict[str, object]]:
    """Rows and bytes of each stored table, its indexes apart, and bytes per row."""
    result = []
    refresh_minutes(engine)
    with engine.connect() as db:
        for name in STORED_TABLES:
            table, is_hypertable = _storage_of(db, name)
            size = HYPERTABLE_SIZE if is_hypertable else TABLE_SIZE
            data, indexes = db.execute(text(size), {"t": table}).one()
            rows = db.scalar(text(f"SELECT count(*) FROM {name}"))
            per_row = (data + indexes) / rows if rows else 0
            result.append(
                {"table": name, "rows": rows, "data": data, "indexes": indexes, "per_row": per_row}
            )
    return result


TABLE_SIZE = "SELECT pg_table_size(:t), pg_indexes_size(:t)"
# TOAST holds the compressed columns, so it counts as data.
HYPERTABLE_SIZE = (
    "SELECT CAST(sum(table_bytes + coalesce(toast_bytes, 0)) AS bigint),"
    " CAST(sum(index_bytes) AS bigint) FROM hypertable_detailed_size(CAST(:t AS regclass))"
)


def _storage_of(db: object, name: str) -> tuple[str, bool]:
    """Where the rows are: a continuous aggregate keeps them in a hypertable of its own."""
    found = db.scalar(
        text(
            "SELECT format('%I.%I', materialization_hypertable_schema,"
            " materialization_hypertable_name) FROM timescaledb_information.continuous_aggregates"
            " WHERE view_name = :v"
        ),
        {"v": name},
    )
    return (found, True) if found else (name, name == "reading_samples")


def compress(engine: Engine) -> None:
    """Compress every chunk of the samples and the minutes, as migration 0016 sorts them.
    For a measuring database only."""
    with engine.execution_options(isolation_level="AUTOCOMMIT").connect() as db:
        for name in ("reading_samples", "reading_minutes"):
            chunks = (
                f"SELECT compress_chunk(c, if_not_compressed => true) FROM show_chunks('{name}') c"
            )
            db.execute(text(chunks)).all()


def one_table(engine: Engine) -> dict[str, float]:
    """Bytes per timed reading in the smaller table that S-179 measured: no boot ID, sequence,
    position or signal list version. A copy for the comparison only, dropped again.
    """
    with engine.execution_options(isolation_level="AUTOCOMMIT").connect() as db:
        for statement in ONE_TABLE:
            db.execute(text(statement))
        try:
            rows = db.scalar(text("SELECT count(*) FROM bench_one_table"))
            before = sum(db.execute(text(HYPERTABLE_SIZE), {"t": "bench_one_table"}).one())
            db.execute(text("SELECT compress_chunk(c) FROM show_chunks('bench_one_table') c")).all()
            after = sum(db.execute(text(HYPERTABLE_SIZE), {"t": "bench_one_table"}).one())
        finally:
            db.execute(text("DROP TABLE bench_one_table"))
    return {"rows": rows, "per_row": before / rows, "compressed_per_row": after / rows}


ONE_TABLE = [
    "CREATE TABLE bench_one_table (device_id varchar(64) NOT NULL, signal_id bigint NOT NULL,"
    " t timestamptz NOT NULL, quality smallint NOT NULL, age_ms bigint NOT NULL,"
    " value_int bigint, value_bool boolean, PRIMARY KEY (device_id, signal_id, t))",
    "SELECT create_hypertable('bench_one_table', by_range('t', INTERVAL '1 day'),"
    " create_default_indexes => false)",
    f"ALTER TABLE bench_one_table SET (timescaledb.enable_columnstore, {SEGMENTS},"
    " timescaledb.orderby = 't')",
    "INSERT INTO bench_one_table SELECT device_id, signal_id, t, quality, age_ms, value_int,"
    " value_bool FROM reading_samples",
]


def queries(engine: Engine, device_id: str, repeats: int = REPEATS) -> dict[str, dict[str, float]]:
    """Time the questions the dashboard and ingest ask, through the backend's own code."""
    with Session(engine) as session:
        tank_id = register(session, device_id)
        newest = select(ScanRow.unix_time_s).where(ScanRow.device_id == device_id)
        now = session.scalar(newest.order_by(ScanRow.unix_time_s.desc()).limit(1)) + 1
        end = datetime.fromtimestamp(now, UTC)
        rules = liveness.get_stale_rules()

        def minutes(days: int) -> Callable[[], object]:
            start = end - timedelta(days=days)
            ask = reading_minutes.get_tank_reading_minutes
            return lambda: ask(session, SERVICE, tank_id, start, end)

        asked = {
            "latest": lambda: latest.get_latest(session, SERVICE, now, rules, device_id),
            "minutes, 1 day": minutes(1),
            "minutes, 31 days": minutes(31),
            "readings, 1 hour": lambda: readings.get_readings(
                session, SERVICE, device_id, RADAR, now - SECONDS_PER_HOUR, now
            ),
            "alarms, 1 day": lambda: alarm_history.get_alarm_history(
                session, SERVICE, tank_id, now - SECONDS_PER_DAY, now
            ),
            "daily limit check": lambda: limits.count_tank_records_today(session, tank_id),
        }
        return {name: _timed(ask, repeats) for name, ask in asked.items()}


def _timed(ask: Callable[[], object], repeats: int = REPEATS) -> dict[str, float]:
    """Milliseconds of ``repeats`` runs after one that is not counted."""
    ask()
    times = []
    for _ in range(repeats):
        start = time.perf_counter()
        ask()
        times.append(1000 * (time.perf_counter() - start))
    return {"median_ms": statistics.median(times), "p95_ms": sorted(times)[int(repeats * 0.95)]}


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="tiger_measure", description=__doc__.splitlines()[0])
    steps = parser.add_subparsers(dest="step", required=True)
    step = steps.add_parser("load", help="store simulator batches for new devices")
    step.add_argument("batches", type=Path, help="a file made by tanksim --batches")
    step.add_argument("--devices", nargs="+", required=True, help=f"names after {PREFIX}")
    step = steps.add_parser("fill", help="copy a loaded hour back in time")
    step.add_argument("device")
    step.add_argument("--hours", type=int, default=24)
    step.add_argument("--noise", type=int, default=0)
    kind = step.add_mutually_exclusive_group()
    kind.add_argument("--scans-only", action="store_true")
    kind.add_argument("--pack", action="store_true", help="compress after each day")
    steps.add_parser("sizes", help="rows and bytes per table")
    steps.add_parser("compress", help="compress samples and minutes")
    steps.add_parser("one-table", help="size of S-179's smaller table")
    step = steps.add_parser("queries", help="time the backend's queries")
    step.add_argument("device")
    step.add_argument("--repeats", type=int, default=REPEATS)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Run one step and print its figures."""
    args = _parser().parse_args(argv)
    engine = create_engine(os.environ[DATABASE_URL_VARIABLE], pool_size=20)
    try:
        with Session(engine) as session:
            check_ours(session)
        start = time.perf_counter()
        if args.step == "load":
            lines = args.batches.read_text().split()
            print(load(engine, lines, [PREFIX + name for name in args.devices]))
        elif args.step == "fill":
            device = PREFIX + args.device
            if args.pack:
                made = fill_packed(engine, device, args.hours, args.noise)
            else:
                made = fill(engine, device, args.hours, args.noise, args.scans_only)
            print("scans:", made)
        elif args.step == "sizes":
            print(*sizes(engine), sep="\n")
        elif args.step == "compress":
            compress(engine)
        elif args.step == "one-table":
            print(one_table(engine))
        else:
            print(*queries(engine, PREFIX + args.device, args.repeats).items(), sep="\n")
        print(f"took {time.perf_counter() - start:.1f} s")
    finally:
        engine.dispose()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
