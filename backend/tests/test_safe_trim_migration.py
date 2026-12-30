"""Migration 0017 with rows in the tables (S-186).

The rows are those of ``test_complete_samples``, written with plain SQL at revision 0013.
None of them has an archive key. TEST DATA ONLY: every device and value here is made up.
"""

from datetime import timedelta

import pytest
from alembic import command
from conftest import POSTGRES, alembic_config, has_timescale
from sqlalchemy import Engine, inspect, text
from test_complete_samples import READINGS, migrate, old, rows  # noqa: F401  (a fixture)
from test_compress import JOBS, REFRESH, RETENTION, all_minutes, slices
from test_compress import run as run_policy
from test_reading_samples import refresh_minutes
from test_trim import plain  # noqa: F401  (a fixture)

from bench.tiger_measure import compress

# Table, columns, and whether only some rows are in it.
INDEXES = {
    "ix_alarm_events_scan_record_id": ("alarm_events", ["scan_record_id"], False),
    "ix_scan_records_not_archived": ("scan_records", ["unix_time_s"], True),
}

FIRST_RUN = (
    "SELECT s.next_start - now() FROM timescaledb_information.job_stats s"
    " JOIN timescaledb_information.jobs j USING (job_id) WHERE j.proc_name = 'policy_retention'"
)


def indexes(engine: Engine) -> dict[str, tuple]:
    found = inspect(engine)
    return {
        index["name"]: (
            table,
            index["column_names"],
            any(option.endswith("_where") for option in index.get("dialect_options", {})),
        )
        for table in ("alarm_events", "scan_records")
        for index in found.get_indexes(table)
        if index["name"] in INDEXES
    }


def jobs(engine: Engine) -> dict[tuple, tuple]:
    with engine.connect() as db:
        found = db.execute(text(JOBS)).all()
    return {
        (job.proc_name, job.hypertable_name): (job.schedule_interval, job.config) for job in found
    }


@pytest.mark.postgres
def test_up_down_and_up_again_keeps_every_row(old: Engine, database_url: str) -> None:  # noqa: F811
    migrate(database_url, "0016")
    on_timescale = old.dialect.name == POSTGRES and has_timescale(old)
    if on_timescale:
        refresh_minutes(old)
        compress(old)
    policies = jobs(old) if on_timescale else {}
    minutes = all_minutes(old) if on_timescale else []
    samples = rows(old)
    assert len(samples) == 4 * len(READINGS)
    assert indexes(old) == {}

    for _ in range(2):
        command.upgrade(alembic_config(database_url), "0017")
        assert indexes(old) == INDEXES
        assert rows(old) == samples
        if on_timescale:
            without = {name: job for name, job in policies.items() if RETENTION not in name}
            assert jobs(old) == without and len(without) == len(policies) - 1
            run_policy(old, REFRESH)
            assert all_minutes(old) == minutes
            assert all(part.is_compressed for part in slices(old, "reading_samples"))
        migrate(database_url, "0016", down=True)
        assert indexes(old) == {}
        assert rows(old) == samples
        if on_timescale:
            assert jobs(old) == policies
            assert all_minutes(old) == minutes
            with old.connect() as db:
                # The old policy would drop the oldest rows, so there is a day to stop it.
                assert db.scalar(text(FIRST_RUN)) > timedelta(hours=23)


@pytest.mark.parametrize("dialect", ["sqlite", POSTGRES])
def test_without_timescaledb_only_the_indexes_change(plain: Engine, database_url: str) -> None:  # noqa: F811
    assert indexes(plain) == INDEXES
    migrate(database_url, "0016", down=True)
    assert indexes(plain) == {}
    migrate(database_url, "0017")
    assert indexes(plain) == INDEXES
