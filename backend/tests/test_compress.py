"""Compressed readings and minutes (S-185, migration 0016), with slices really compressed.

The policies' jobs are run by hand (S-105). Storing and asking go through ``site``, whose
connections all have the restricted role of the backend; the policies run as the owner.
TEST DATA ONLY: every device and value here is made up.
"""

import time
from datetime import timedelta
from io import StringIO

import pytest
from alembic import command
from alembic.config import Config
from conftest import ALEMBIC_INI, POSTGRES, TIMESCALE_JOBS
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from test_backend_role import EXPECTED, backend, held  # noqa: F401  (a fixture)
from test_complete_samples import MINUTES as ALL_MINUTES
from test_complete_samples import migrate, old, rows  # noqa: F401  (a fixture)
from test_one_table import MESSAGES, RADAR, SWITCH, Ask, T, ask, ingest, scan  # noqa: F401
from test_one_table import site as owner_site  # noqa: F401  (a fixture)
from test_postgres import granted  # noqa: F401  (a fixture)
from test_reading_samples import refresh_minutes

from bench.tiger_measure import compress

pytestmark = pytest.mark.parametrize("dialect", [POSTGRES])

SLICE_S, DAY_S = 6 * 3600, 86_400
REFRESH, RETENTION = "policy_refresh_continuous_aggregate", "policy_retention"
COMPRESS = "policy_compression"
JOBS = f"SELECT job_id, proc_name, hypertable_name, schedule_interval, config {TIMESCALE_JOBS}"
SAMPLES, MINUTES = "reading_samples", "reading_minutes"
# Each slice with its length, whether its policy is due, and whether it is compressed, fully or
# with late rows waiting beside it. Bit 8 of the status says that such rows wait.
SLICES = (
    "SELECT c.range_end - c.range_start AS length, c.range_end < now() - CAST(:after AS interval)"
    " AS due, c.is_compressed, _timescaledb_functions.chunk_status(s) & 8 > 0 AS has_late_rows"
    " FROM show_chunks(CAST(:name AS regclass)) s JOIN timescaledb_information.chunks c"
    " ON format('%I.%I', c.chunk_schema, c.chunk_name)::regclass = s ORDER BY c.range_start"
)
SETTINGS = (
    "SELECT segmentby, orderby FROM timescaledb_information.hypertable_columnstore_settings"
    " ORDER BY orderby"
)
COPY_ONE = (
    "INSERT INTO reading_samples SELECT * FROM reading_samples WHERE signal_id = 1001"
    " ORDER BY t LIMIT 1"
)

# A reading that is one more of the newest one's minute.
LATE = (
    "INSERT INTO reading_samples (device_id, signal_id, t, sequence, boot_id, position,"
    " signal_list_version, quality, age_ms, value_int) SELECT device_id, signal_id,"
    " t + INTERVAL '1 second', :sequence, boot_id, 0, 1, 0, 5, 30000 + :sequence"
    " FROM reading_samples WHERE signal_id = 1001 ORDER BY t DESC, device_id, position LIMIT 1"
)
NEW_SLICE = (
    "SELECT time_interval FROM timescaledb_information.dimensions"
    " WHERE hypertable_name = 'reading_samples'"
)


@pytest.fixture
def site(owner_site: Engine, backend: Engine) -> Engine:  # noqa: F811
    return backend


def run(engine: Engine, policy: str) -> None:
    with engine.execution_options(isolation_level="AUTOCOMMIT").connect() as db:
        found = db.execute(text(JOBS)).all()
        jobs = [job.job_id for job in found if job.proc_name == policy]
        assert jobs
        for job in jobs:
            db.execute(text("CALL run_job(:job)"), {"job": job})


def slices(engine: Engine, name: str, after: str = "0") -> list:
    with engine.connect() as db:
        return db.execute(text(SLICES), {"name": name, "after": after}).all()


def assert_packed(engine: Engine, late: bool = False) -> None:
    """Every slice of both tables is compressed, with late rows beside it or without."""
    for name in (SAMPLES, MINUTES):
        found = slices(engine, name)
        assert found and all(c.is_compressed for c in found)
        assert any(c.has_late_rows for c in found) == late


def all_minutes(engine: Engine) -> list[tuple]:
    with engine.connect() as db:
        return [tuple(row) for row in db.execute(text(ALL_MINUTES))]


def test_the_settings_are_those_of_the_design(engine: Engine) -> None:
    with engine.connect() as db:
        settings = [tuple(row) for row in db.execute(text(SETTINGS))]
        jobs = {
            (job.proc_name, job.hypertable_name): (job.schedule_interval, job.config)
            for job in db.execute(text(JOBS))
        }
    assert settings == [
        ("device_id,signal_id", "minute"),
        ("device_id,signal_id", "t,sequence"),
    ]
    every, samples = jobs[COMPRESS, SAMPLES]
    assert (every, samples["compress_after"]) == (timedelta(minutes=15), "01:00:00")
    every, minutes = jobs[COMPRESS, MINUTES]
    assert (every, minutes["compress_after"]) == (timedelta(days=1), "7 days")
    # A minute must never be made again from readings that were dropped (S-181).
    assert jobs[REFRESH, MINUTES][1]["start_offset"] == "90 days"
    # Only our own trim drops readings (S-186).
    assert (RETENTION, SAMPLES) not in jobs


def test_the_policies_compress_what_ended_long_enough_ago(engine: Engine, site: Engine) -> None:
    now = int(time.time())
    ingest(site, [scan(n, now - n * SLICE_S, n) for n in range(4)], [scan(9, now - 30 * DAY_S, 9)])
    refresh_minutes(engine)
    run(engine, COMPRESS)

    for name, after, number in ((SAMPLES, "1 hour", 5), (MINUTES, "7 days", 2)):
        found = slices(engine, name, after)
        assert len(found) >= number
        assert [c.is_compressed for c in found] == [c.due for c in found]
        assert {c.due for c in found} == {True, False}
    assert {c.length for c in slices(engine, SAMPLES)} == {timedelta(hours=6)}


def test_a_late_scan_is_found_and_corrects_its_compressed_minute(
    engine: Engine,
    site: Engine,
    ask: Ask,  # noqa: F811
) -> None:
    # 40 days ago: both slices are old enough, and the refresh still looks there.
    start = (int(time.time()) - 40 * DAY_S) // SLICE_S * SLICE_S
    first, late = [scan(1, start, 10_000), scan(3, start + 2, 12_000)], [scan(2, start + 1, 20_000)]

    def answer() -> tuple[list, list]:
        params = {"signal": RADAR, "from": start, "to": start + 60}
        points = ask("devices/DEV-A/readings", **params)["points"]
        with site.connect() as db:
            minutes = db.execute(text("SELECT samples, max_value, avg_value FROM reading_minutes"))
            return [(p["sequence"], p["value"]) for p in points], [tuple(row) for row in minutes]

    ingest(site, first)
    run(engine, REFRESH)
    run(engine, COMPRESS)
    assert_packed(engine)
    assert answer() == ([(1, 10_000), (3, 12_000)], [(2, 12_000, 11_000)])

    ingest(site, late)
    corrected = [(1, 10_000), (2, 20_000), (3, 12_000)]
    assert answer()[0] == corrected
    run(engine, REFRESH)
    assert_packed(engine, late=True)
    assert answer() == (corrected, [(3, 20_000, 14_000)])

    run(engine, COMPRESS)
    assert_packed(engine)
    # Both messages again: nothing is added.
    ingest(site, first, late)
    run(engine, REFRESH)
    assert_packed(engine)
    assert answer() == (corrected, [(3, 20_000, 14_000)])


def test_the_key_refuses_a_copy_of_a_compressed_reading(engine: Engine, site: Engine) -> None:
    ingest(site, *MESSAGES)
    refresh_minutes(engine)
    run(engine, COMPRESS)
    assert_packed(engine)
    before = rows(engine)

    with pytest.raises(IntegrityError, match="pk_reading_samples"), site.begin() as db:
        db.execute(text(COPY_ONE))
    assert rows(engine) == before


def test_every_answer_is_the_same_after_compression(
    engine: Engine,
    site: Engine,
    ask: Ask,  # noqa: F811
) -> None:
    window = {"start_time": "2025-11-21T00:00:00Z", "end_time": "2025-11-21T00:05:00Z"}
    spans = [(T - 100, T + 100), (T + 1, T + 3), (T + 5, T + 61)]

    def answers() -> list[dict]:
        return [
            *(
                ask("devices/DEV-A/readings", **{"signal": signal, "from": start, "to": end})
                for signal in (RADAR, SWITCH)
                for start, end in spans
            ),
            ask("devices/DEV-A/latest"),
            *(ask(f"tanks/{tank}/readings/minutes", **window) for tank in (1, 2)),
        ]

    ingest(site, *MESSAGES)
    refresh_minutes(engine)
    before = answers()
    assert [len(a["points"]) for a in before[:6]] == [6, 2, 2, 1, 0, 0]
    assert before[6]["values"] and before[7]["minutes"] and before[8]["minutes"]

    run(engine, COMPRESS)
    assert_packed(engine)
    assert answers() == before


def test_the_role_has_the_same_rights_on_compressed_tables(engine: Engine, site: Engine) -> None:
    ingest(site, *MESSAGES)
    refresh_minutes(engine)
    run(engine, COMPRESS)
    assert_packed(engine)
    with engine.begin() as db:
        assert held(db) == EXPECTED


def test_up_down_and_up_again_loses_nothing(old: Engine, database_url: str) -> None:  # noqa: F811
    migrate(database_url, "0015")
    refresh_minutes(old)
    # The readings of 100 days ago go, and their minutes stay.
    run(old, RETENTION)
    minutes, samples = all_minutes(old), rows(old)
    assert len({row[2] for row in minutes}) == 2
    with old.connect() as db:
        jobs = db.execute(text(JOBS)).all()

    for sequence in (101, 102):
        migrate(database_url, "0016")
        # At once: yesterday's slice may have ended less than an hour ago.
        compress(old)
        assert_packed(old)
        assert (rows(old), all_minutes(old)) == (samples, minutes)
        run(old, REFRESH)
        assert all_minutes(old) == minutes

        # Late readings beside the compressed ones have to survive the way back too.
        with old.begin() as db:
            db.execute(text(LATE), {"sequence": sequence})
        run(old, REFRESH)
        late_samples, late_minutes = rows(old), all_minutes(old)
        assert len(late_samples) == len(samples) + 1 and late_minutes != minutes
        assert_packed(old, late=True)
        samples, minutes = late_samples, late_minutes

        migrate(database_url, "0015", down=True)
        assert not any(c.is_compressed for n in (SAMPLES, MINUTES) for c in slices(old, n))
        assert (rows(old), all_minutes(old)) == (samples, minutes)
        with old.connect() as db:
            assert db.execute(text(JOBS)).all() == jobs
            assert set(db.execute(text(SETTINGS))) == {(None, None)}
            assert db.scalar(text(NEW_SLICE)) == timedelta(days=1)


def test_without_timescaledb_nothing_changes(database_url: str) -> None:
    """The printed script makes plain tables, as on a server that has no TimescaleDB."""
    output = StringIO()
    config = Config(ALEMBIC_INI, output_buffer=output)
    config.set_main_option("sqlalchemy.url", database_url)
    command.upgrade(config, "0015", sql=True)
    engine = create_engine(database_url)

    def tables() -> dict[str, str]:
        found = inspect(engine)
        return {name: repr(found.get_columns(name)) for name in found.get_table_names()}

    try:
        with engine.execution_options(isolation_level="AUTOCOMMIT").connect() as db:
            db.exec_driver_sql(output.getvalue())
        before = tables()
        migrate(database_url, "0016")
        assert tables() == before
        migrate(database_url, "0015", down=True)
        assert tables() == before
        with engine.connect() as db:
            assert db.scalar(text("SELECT version_num FROM alembic_version")) == "0015"
    finally:
        engine.dispose()
