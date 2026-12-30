"""Migration 0014 with rows in the tables, and the rules of a complete sample (S-182).

The rows are written with plain SQL, so later changes to the models do not touch these tests.
TEST DATA ONLY: every device and value here is made up.
"""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from alembic import command
from conftest import POSTGRES, alembic_config, has_timescale, pause_timescale_policies
from sqlalchemy import Engine, MetaData, Table, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError
from test_postgres import ROLE

ON_TIMESCALE = pytest.mark.parametrize("dialect", [POSTGRES])
SAMPLES = "reading_samples"
NEW_KEY = ["device_id", "signal_id", "t", "sequence", "boot_id", "position"]
OLD_KEY = ["scan_record_id", "position", "t"]
OLD_INDEX = {"ix_reading_samples_device_signal_t": ["device_id", "signal_id", "t"]}
BOOT_A, BOOT_B = b"\x0a" * 16, b"\x0b" * 16
NOW = datetime.now(UTC).replace(second=0, microsecond=0)
YESTERDAY, LONG_AGO = NOW - timedelta(days=1), NOW - timedelta(days=100)
# (signal, quality, age, value_int, value_bool); the level comes twice in one scan.
READINGS = [(1001, 0, 5, 12_000, None), (1001, 1, 900, 12_001, None)] + [
    (2001, 3, 70, None, None),
    (3021, 0, 11, None, True),
]
# (device, boot, sequence, signal list version, time); two devices share a time and a sequence.
SCANS = [
    ("DEV-A", BOOT_A, 1, 1, LONG_AGO),
    ("DEV-A", BOOT_A, 2, 1, YESTERDAY),
    ("DEV-A", BOOT_B, 2, 2, YESTERDAY),
    ("DEV-B", BOOT_A, 2, 3, YESTERDAY),
    ("DEV-B", BOOT_A, 3, 3, None),
]
# What each sample must hold, taken from the tables that held it before.
ORIGINALS = (
    "SELECT s.device_id, r.signal_id, s.unix_time_s, s.sequence, s.boot_id, r.position,"
    " s.signal_list_version, r.quality, r.age_ms, r.value_int, r.value_bool"
    " FROM scan_records s JOIN readings r ON r.scan_record_id = s.id WHERE s.time_known"
)
MINUTES = "SELECT * FROM reading_minutes ORDER BY device_id, signal_id, minute"
JOB = "SELECT job_id FROM timescaledb_information.jobs WHERE proc_name = :proc"


@pytest.fixture
def old(database_url: str) -> Iterator[Engine]:
    """A database at revision 0013 with scans, their readings and their samples."""
    command.upgrade(alembic_config(database_url), "0013")
    engine = create_engine(database_url)
    if engine.dialect.name == POSTGRES and has_timescale(engine):
        pause_timescale_policies(engine)
    fill(engine)
    yield engine
    engine.dispose()


def table(engine: Engine, name: str) -> Table:
    return Table(name, MetaData(), autoload_with=engine)


def fill(engine: Engine) -> None:
    scans, readings, samples = (
        table(engine, n) for n in ("scan_records", "readings", "reading_samples")
    )
    with engine.begin() as db:
        for row_id, (device, boot, sequence, version, t) in enumerate(SCANS, start=1):
            scan = {"id": row_id, "device_id": device, "boot_id": boot, "sequence": sequence}
            scan |= {"signal_list_version": version, "uptime_ms": 0, "time_known": t is not None}
            db.execute(scans.insert().values(scan | {"unix_time_s": t and int(t.timestamp())}))
            for position, (signal, quality, age, number, state) in enumerate(READINGS):
                row = {"scan_record_id": row_id, "position": position, "signal_id": signal}
                row |= {"quality": quality, "value_int": number, "value_bool": state}
                db.execute(readings.insert().values(row | {"age_ms": age}))
                if t is not None:
                    db.execute(samples.insert().values(row | {"t": t, "device_id": device}))


def migrate(url: str, revision: str, down: bool = False) -> None:
    config = alembic_config(url)
    (command.downgrade if down else command.upgrade)(config, revision)


def rows(engine: Engine) -> list[dict]:
    samples = table(engine, SAMPLES)
    with engine.connect() as db:
        found = [dict(row) for row in db.execute(select(samples)).mappings()]
    for row in found:
        # SQLite gives the time back without its zone; it is UTC either way.
        row["t"] = int(row["t"].replace(tzinfo=row["t"].tzinfo or UTC).timestamp())
    return sorted(found, key=lambda row: repr(sorted(row.items())))


def originals(engine: Engine) -> list[tuple]:
    with engine.connect() as db:
        found = [tuple(row) for row in db.execute(text(ORIGINALS))]
    return sorted((*row[:-1], None if row[-1] is None else bool(row[-1])) for row in found)


def shape(engine: Engine) -> tuple[list[str], dict[str, list[str]], list[str]]:
    """The key's columns, the other indexes and the tables referred to."""
    found = inspect(engine)
    indexes = {i["name"]: i["column_names"] for i in found.get_indexes(SAMPLES)}
    linked = [key["referred_table"] for key in found.get_foreign_keys(SAMPLES)]
    return found.get_pk_constraint(SAMPLES)["constrained_columns"], indexes, linked


@pytest.mark.postgres
def test_up_down_and_up_again_keeps_every_row_and_fills_it_in(
    old: Engine, database_url: str
) -> None:
    before = rows(old)
    assert len(before) == 4 * len(READINGS)
    assert shape(old) == (OLD_KEY, OLD_INDEX, ["scan_records"])

    columns = [*NEW_KEY, "signal_list_version", "quality", "age_ms", "value_int", "value_bool"]
    for _ in range(2):
        migrate(database_url, "0014")
        assert shape(old) == (NEW_KEY, {}, [])
        after = rows(old)
        assert set(after[0]) == set(columns)
        by_key = sorted((tuple(row[c] for c in columns) for row in after), key=repr)
        assert by_key == sorted(originals(old), key=repr)

        migrate(database_url, "0013", down=True)
        assert shape(old) == (OLD_KEY, OLD_INDEX, ["scan_records"])
        assert rows(old) == before


@pytest.mark.postgres
def test_a_sample_without_its_reading_stops_the_upgrade(old: Engine, database_url: str) -> None:
    with old.begin() as db:
        db.execute(text("DELETE FROM readings WHERE scan_record_id = 1 AND position = 2"))
    before = rows(old)

    with pytest.raises(RuntimeError, match="nothing changed: 1 rows .* have no reading"):
        migrate(database_url, "0014")
    assert rows(old) == before
    assert shape(old) == (OLD_KEY, OLD_INDEX, ["scan_records"])


@pytest.mark.postgres
def test_a_sample_without_its_scan_stops_the_downgrade(old: Engine, database_url: str) -> None:
    migrate(database_url, "0014")
    with old.begin() as db:
        db.execute(text("DELETE FROM readings WHERE scan_record_id = 1"))
        db.execute(text("DELETE FROM scan_records WHERE id = 1"))
    before = rows(old)

    with pytest.raises(RuntimeError, match="nothing changed: 4 rows .* have no scan"):
        migrate(database_url, "0013", down=True)
    assert rows(old) == before
    assert shape(old) == (NEW_KEY, {}, [])


@ON_TIMESCALE
def test_every_minute_stays_as_it_was(old: Engine, database_url: str) -> None:
    autocommit = old.execution_options(isolation_level="AUTOCOMMIT")

    def run(policy: str) -> None:
        with autocommit.connect() as db:
            db.execute(text("CALL run_job(:job)"), {"job": db.scalar(text(JOB), {"proc": policy})})

    def minutes() -> list[tuple]:
        with old.connect() as db:
            return [tuple(row) for row in db.execute(text(MINUTES))]

    with autocommit.connect() as db:
        db.execute(text("CALL refresh_continuous_aggregate('reading_minutes', NULL, NULL)"))
    run("policy_retention")
    before = minutes()
    # The samples of 100 days ago are gone, and their minutes are not.
    assert len(rows(old)) == 3 * len(READINGS)
    assert {row[2] for row in before} == {LONG_AGO, YESTERDAY}

    for revision, down in (("0014", False), ("0013", True), ("0014", False)):
        migrate(database_url, revision, down)
        assert minutes() == before
        run("policy_refresh_continuous_aggregate")
        assert minutes() == before


@ON_TIMESCALE
def test_the_table_keeps_its_policies_and_the_roles_rights(old: Engine, database_url: str) -> None:
    jobs = text("SELECT proc_name, config FROM timescaledb_information.jobs ORDER BY job_id")
    held = text(
        "SELECT p FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p"
        " WHERE has_table_privilege(:role, 'reading_samples', p)"
    )
    with old.begin() as db:
        db.execute(text(f"GRANT SELECT, INSERT ON {SAMPLES} TO {ROLE}"))
        before = db.execute(jobs).all()

    migrate(database_url, "0014")
    with old.connect() as db:
        assert db.execute(jobs).all() == before
        assert db.scalars(held, {"role": ROLE}).all() == ["SELECT", "INSERT"]


GOOD = {
    "device_id": "DEV-A",
    "signal_id": 1001,
    "t": YESTERDAY,
    "sequence": 9,
    "boot_id": BOOT_A,
    "position": 0,
    "signal_list_version": 1,
    "quality": 0,
    "age_ms": 5,
    "value_int": 12_000,
    "value_bool": None,
}


@pytest.mark.postgres
def test_the_database_refuses_a_bad_sample(engine: Engine) -> None:
    samples = table(engine, SAMPLES)
    bad = [
        {"quality": 3},
        {"quality": 4, "value_int": None, "value_bool": False},
        {"value_int": None},
        {"value_bool": True},
        {"quality": 5},
        *({column: -1} for column in ("position", "signal_id", "age_ms", "sequence")),
        {"signal_list_version": -1},
        *({c: None} for c in ("age_ms", "boot_id", "sequence", "signal_list_version")),
        # The row itself, a second time.
        {},
    ]
    with engine.begin() as db:
        db.execute(samples.insert().values(GOOD))
        db.execute(samples.insert().values(GOOD | {"position": 1, "quality": 3, "value_int": None}))
    for change in bad:
        with pytest.raises(IntegrityError), engine.begin() as db:
            # Position 2 is free, so only the change itself can be refused.
            row = GOOD | ({"position": 2} | change if change else {})
            db.execute(samples.insert().values(row))
    assert len(rows(engine)) == 2
