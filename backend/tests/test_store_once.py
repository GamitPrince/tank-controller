"""Migration 0015 with rows in the tables: each reading once (S-184).

The rows are those of ``test_complete_samples``, written with plain SQL at revision 0013.
TEST DATA ONLY: every device and value here is made up.
"""

from io import StringIO

import pytest
from alembic import command
from alembic.config import Config
from conftest import ALEMBIC_INI, POSTGRES
from sqlalchemy import Engine, inspect, select, text
from sqlalchemy.exc import DBAPIError
from test_complete_samples import JOB, MINUTES, READINGS, SCANS, migrate, old, rows, table  # noqa: F401
from test_postgres import ROLE

OLD, NEW = "readings", "untimed_readings"
ON_TIMESCALE = pytest.mark.parametrize("dialect", [POSTGRES])
UNTIMED_SCAN = 5
STOPPED = "nothing changed: 1 rows of readings have no equal row in reading_samples"
# DEV-B's scan with a known time; each test spoils one of its samples.
ONE_SAMPLE = "device_id = 'DEV-B' AND position ="


@pytest.fixture
def before(old: Engine, database_url: str) -> Engine:  # noqa: F811
    """The database at revision 0014."""
    migrate(database_url, "0014")
    return old


def readings(engine: Engine, name: str) -> list[tuple]:
    stored = table(engine, name)
    with engine.connect() as db:
        return [tuple(row) for row in db.execute(select(stored).order_by(*stored.primary_key))]


def constraints(engine: Engine, name: str) -> set[str]:
    found = inspect(engine)
    keys = [found.get_pk_constraint(name), *found.get_foreign_keys(name)]
    return {key["name"] for key in [*keys, *found.get_check_constraints(name)]}


def names(name: str) -> set[str]:
    checks = ("quality_known", "value_matches_quality", "position_uint", "signal_id_uint")
    return {f"ck_{name}_{check}" for check in (*checks, "age_ms_uint")} | {
        f"pk_{name}",
        f"fk_{name}_scan_record_id",
    }


@pytest.mark.postgres
def test_up_down_and_up_again_keeps_every_reading_once(before: Engine, database_url: str) -> None:
    all_readings, samples = readings(before, OLD), rows(before)
    assert len(all_readings) == len(SCANS) * len(READINGS)
    untimed = [row for row in all_readings if row[0] == UNTIMED_SCAN]
    assert len(untimed) == len(READINGS)

    for _ in range(2):
        migrate(database_url, "0015")
        assert OLD not in inspect(before).get_table_names()
        assert readings(before, NEW) == untimed
        assert rows(before) == samples
        assert constraints(before, NEW) == names(NEW)

        migrate(database_url, "0014", down=True)
        assert NEW not in inspect(before).get_table_names()
        assert readings(before, OLD) == all_readings
        assert rows(before) == samples
        assert constraints(before, OLD) == names(OLD)


@pytest.mark.postgres
@pytest.mark.parametrize(
    "spoil",
    [
        f"DELETE FROM reading_samples WHERE {ONE_SAMPLE} 2",
        *(
            f"UPDATE reading_samples SET {change} WHERE {ONE_SAMPLE} 0"
            for change in (
                "value_int = 12009",
                "value_int = NULL, quality = 3",
                "quality = 1",
                "age_ms = 6",
                "signal_id = 1002",
                "signal_list_version = 9",
                "sequence = 9",
                "position = 9",
            )
        ),
        f"UPDATE reading_samples SET value_bool = NOT value_bool WHERE {ONE_SAMPLE} 3",
    ],
)
def test_a_missing_or_different_sample_stops_the_upgrade(
    before: Engine, database_url: str, spoil: str
) -> None:
    with before.begin() as db:
        assert db.execute(text(spoil)).rowcount == 1
    all_readings, samples = readings(before, OLD), rows(before)

    with pytest.raises(RuntimeError, match=STOPPED):
        migrate(database_url, "0015")
    assert readings(before, OLD) == all_readings
    assert rows(before) == samples
    assert constraints(before, OLD) == names(OLD)


@pytest.mark.postgres
def test_a_sample_at_another_time_stops_the_upgrade(before: Engine, database_url: str) -> None:
    samples = table(before, "reading_samples")
    one = (samples.c.device_id == "DEV-B") & (samples.c.position == 0)
    with before.begin() as db:
        t = db.scalar(select(samples.c.t).where(one))
        db.execute(samples.update().where(one).values(t=t.replace(second=1)))

    with pytest.raises(RuntimeError, match=STOPPED):
        migrate(database_url, "0015")


@ON_TIMESCALE
def test_every_minute_stays_as_it_was(before: Engine, database_url: str) -> None:
    autocommit = before.execution_options(isolation_level="AUTOCOMMIT")

    def run(policy: str) -> None:
        with autocommit.connect() as db:
            db.execute(text("CALL run_job(:job)"), {"job": db.scalar(text(JOB), {"proc": policy})})

    def minutes() -> list[tuple]:
        with before.connect() as db:
            return [tuple(row) for row in db.execute(text(MINUTES))]

    with autocommit.connect() as db:
        db.execute(text("CALL refresh_continuous_aggregate('reading_minutes', NULL, NULL)"))
    expected, all_readings = minutes(), readings(before, OLD)
    assert expected

    migrate(database_url, "0015")
    run("policy_refresh_continuous_aggregate")
    assert minutes() == expected
    # The samples of 100 days ago go, their minutes stay, and going back does not return them.
    run("policy_retention")
    migrate(database_url, "0014", down=True)
    assert readings(before, OLD) == [row for row in all_readings if row[0] != 1]
    migrate(database_url, "0015")
    assert minutes() == expected


@ON_TIMESCALE
def test_the_role_keeps_its_rights_through_the_rename(before: Engine, database_url: str) -> None:
    held = text(
        "SELECT p FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p"
        " WHERE has_table_privilege(:role, 'untimed_readings', p)"
    )
    with before.begin() as db:
        db.execute(text(f"GRANT SELECT, INSERT ON {OLD} TO {ROLE}"))

    migrate(database_url, "0015")
    with before.connect() as db:
        assert db.scalars(held, {"role": ROLE}).all() == ["SELECT", "INSERT"]


@ON_TIMESCALE
@pytest.mark.parametrize("spoiled", [False, True])
def test_the_migration_as_a_script_checks_too(
    before: Engine, database_url: str, spoiled: bool
) -> None:
    output = StringIO()
    config = Config(ALEMBIC_INI, output_buffer=output)
    config.set_main_option("sqlalchemy.url", database_url)
    command.upgrade(config, "0014:0015", sql=True)
    if spoiled:
        with before.begin() as db:
            db.execute(text(f"DELETE FROM reading_samples WHERE {ONE_SAMPLE} 2"))
    all_readings = readings(before, OLD)
    untimed = [row for row in all_readings if row[0] == UNTIMED_SCAN]

    with before.execution_options(isolation_level="AUTOCOMMIT").connect() as db:
        if spoiled:
            with pytest.raises(DBAPIError, match=STOPPED):
                db.exec_driver_sql(output.getvalue())
            db.exec_driver_sql("ROLLBACK")
        else:
            db.exec_driver_sql(output.getvalue())
    if spoiled:
        assert readings(before, OLD) == all_readings
    else:
        assert readings(before, NEW) == untimed
