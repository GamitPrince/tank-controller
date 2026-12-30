"""The trim on TimescaleDB: whole slices, and never a minute lost (S-186).

The rows are made and trimmed as in ``test_trim.py``. TEST DATA ONLY.
"""

import logging
import time
from datetime import UTC, datetime

import pytest
from conftest import POSTGRES, let_refresh_policy_run
from sqlalchemy import Engine, text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.orm import Session
from test_backend_role import backend  # noqa: F401  (a fixture)
from test_compress import SAMPLES, all_minutes, slices
from test_compress import run as run_policy
from test_postgres import granted  # noqa: F401  (a fixture)
from test_reading_samples import refresh_minutes
from test_trim import (
    DAY_S,
    NOTHING,
    ago,
    everything,
    kept,
    kept_readings,
    put,
    run,
)

from bench.tiger_measure import compress
from tankapi import trim as module
from tankapi.trim import Trimmed, TrimRefused, trim

pytestmark = pytest.mark.parametrize("dialect", [POSTGRES])

SLICE_S, HOUR_S = 6 * 3600, 3600


def refresh_period(json_value: str) -> str:
    """The statement that changes how far back the minutes are refreshed."""
    return (
        "SELECT alter_job(job_id, config => jsonb_set(config, '{start_offset}',"
        f" '{json_value}')) FROM timescaledb_information.jobs"
        " WHERE proc_name = 'policy_refresh_continuous_aggregate'"
    )


REMOVE_REFRESH = "SELECT remove_continuous_aggregate_policy('reading_minutes')"
ADD_REFRESH = (
    "SELECT alter_job(add_continuous_aggregate_policy('reading_minutes', start_offset =>"
    " INTERVAL '90 days', end_offset => INTERVAL '1 minute', schedule_interval =>"
    " INTERVAL '1 minute'), scheduled => false)"
)


def first_kept_slice(days: int = 90) -> int:
    """The start of the slice that the limit falls in. It is an hour more than the days."""
    while True:
        limit = int(time.time()) - days * DAY_S - HOUR_S
        # Not just before the next slice begins: the test takes some seconds.
        if SLICE_S - limit % SLICE_S > 30:
            return limit // SLICE_S * SLICE_S
        time.sleep(1)


def execute(engine: Engine, *statements: str) -> None:
    with engine.execution_options(isolation_level="AUTOCOMMIT").connect() as db:
        for statement in statements:
            db.execute(text(statement))


@pytest.mark.parametrize("compressed", [True, False])
def test_only_whole_slices_go_and_every_minute_stays(engine: Engine, compressed: bool) -> None:
    edge = first_kept_slice()
    put(engine, 1, edge - SLICE_S - 1)
    put(engine, 2, edge - 1)
    # Older than 90 days too, but its slice is not over the limit as a whole.
    put(engine, 3, edge)
    put(engine, 4, ago(0) - 120)
    refresh_minutes(engine)
    if compressed:
        compress(engine)
        assert all(part.is_compressed for part in slices(engine, SAMPLES))
    minutes = all_minutes(engine)
    assert len({row[2] for row in minutes}) == 4

    assert run(engine) == Trimmed(slices=2, readings=0, timed_scans=3, untimed_scans=0)
    assert kept_readings(engine) == [3, 4]
    assert all_minutes(engine) == minutes
    let_refresh_policy_run(engine)
    assert all_minutes(engine) == minutes

    assert run(engine) == NOTHING
    assert kept_readings(engine) == [3, 4]
    assert all_minutes(engine) == minutes


def test_a_scan_that_is_not_archived_holds_its_slice_back(
    engine: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    held = first_kept_slice() - 10 * SLICE_S
    put(engine, 1, held - 1)
    put(engine, 2, held + 5)
    put(engine, 3, held + 10, archived=None)
    put(engine, 4, held + SLICE_S)
    put(engine, 5, ago(0))

    assert run(engine).slices == 1
    assert kept_readings(engine) == [2, 3, 4, 5]
    assert 3 in kept(engine)
    [error] = [r.getMessage() for r in caplog.records if r.levelno == logging.ERROR]
    assert f"{datetime.fromtimestamp(held + 10, UTC)}" in error

    execute(engine, "UPDATE scan_records SET archive_key = 'raw/k'")
    assert run(engine).slices == 2
    assert kept_readings(engine) == [5]


def test_a_minute_refreshed_after_its_readings_went_is_lost(engine: Engine) -> None:
    """Why the trim refuses: this is what it would do with a limit that is too short."""
    put(engine, 1, ago(80))
    put(engine, 2, ago(0) - 120)
    let_refresh_policy_run(engine)
    before = everything(engine), all_minutes(engine)
    assert len({row[2] for row in before[1]}) == 2

    with pytest.raises(TrimRefused, match="further back than 79 days"):
        run(engine, days=79)
    let_refresh_policy_run(engine)
    assert (everything(engine), all_minutes(engine)) == before

    execute(engine, "SELECT drop_chunks('reading_samples', INTERVAL '79 days')")
    let_refresh_policy_run(engine)
    assert len({row[2] for row in all_minutes(engine)}) == 1


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ([refresh_period('"91 days"')], "further back than 90 days"),
        ([refresh_period('"90 days 00:00:01"')], "further back than 90 days"),
        ([refresh_period("null")], "without a limit"),
        ([REMOVE_REFRESH], "no policy refreshes"),
        ([REMOVE_REFRESH, ADD_REFRESH], "never refreshed"),
    ],
)
def test_the_trim_refuses_when_a_minute_could_be_lost(
    engine: Engine, change: list[str], reason: str
) -> None:
    put(engine, 1, ago(100))
    put(engine, 2, ago(0))
    let_refresh_policy_run(engine)
    before = everything(engine)

    execute(engine, *change)
    with pytest.raises(TrimRefused, match=reason):
        trim(engine)
    assert everything(engine) == before


def test_a_shorter_refresh_period_allows_a_shorter_limit(engine: Engine) -> None:
    edge = first_kept_slice(days=40)
    put(engine, 1, edge - 1)
    put(engine, 2, edge)
    put(engine, 3, ago(0) - 120)
    let_refresh_policy_run(engine)
    execute(engine, refresh_period('"40 days"'))
    minutes = all_minutes(engine)

    assert run(engine, days=40).slices == 1
    let_refresh_policy_run(engine)
    assert kept_readings(engine) == [2, 3]
    assert all_minutes(engine) == minutes and len({row[2] for row in minutes}) == 3


def test_an_hour_is_left_for_a_clock_that_is_changed_in_summer(engine: Engine) -> None:
    let_refresh_policy_run(engine)
    with Session(engine) as session:
        limit = module._refreshed_limit(session, 90)
        longer = module._refreshed_limit(session, 91)
    assert ago(90) - HOUR_S - 60 < limit <= ago(90) - HOUR_S
    assert ago(91) - 60 < longer <= ago(91)


def test_nothing_goes_that_the_stopped_refresh_has_not_seen(
    engine: Engine, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    put(engine, 1, first_kept_slice(days=95) - 1)
    put(engine, 2, first_kept_slice(days=95))
    put(engine, 3, ago(0))
    let_refresh_policy_run(engine)
    # TimescaleDB keeps the time of the last run itself, so the test moves it back.
    stopped = module.REFRESHES.text.replace(
        "s.last_successful_finish,", "s.last_successful_finish - INTERVAL '5 days',"
    )
    assert stopped != module.REFRESHES.text
    monkeypatch.setattr(module, "REFRESHES", text(stopped))

    assert trim(engine).slices == 1
    assert kept_readings(engine) == [2, 3]
    [error] = [r.getMessage() for r in caplog.records if r.levelno == logging.ERROR]
    assert "last refreshed" in error


def test_a_late_scan_for_a_dropped_slice_changes_no_minute(engine: Engine) -> None:
    old = first_kept_slice() - 3 * SLICE_S
    put(engine, 1, old)
    put(engine, 2, ago(0) - 120)
    refresh_minutes(engine)
    minutes = all_minutes(engine)
    assert run(engine).slices == 1

    put(engine, 3, old + 1)
    let_refresh_policy_run(engine)
    assert kept_readings(engine) == [2, 3]
    assert run(engine).slices == 1
    let_refresh_policy_run(engine)
    assert kept_readings(engine) == [2]
    assert all_minutes(engine) == minutes


def test_the_backend_stores_a_duplicate_in_a_compressed_slice(
    engine: Engine,
    backend: Engine,  # noqa: F811
) -> None:
    old = ago(40)
    put(backend, 1, old)
    put(backend, 2, ago(0) - 120)
    let_refresh_policy_run(engine)
    compress(engine)
    before, minutes = everything(engine), all_minutes(engine)
    assert run(engine).timed_scans == 1
    assert kept(engine) == [2]

    put(backend, 1, old)
    assert kept(engine) == [1, 2]
    assert everything(engine)[SAMPLES] == before[SAMPLES]
    let_refresh_policy_run(engine)
    run_policy(engine, "policy_compression")
    assert everything(engine)[SAMPLES] == before[SAMPLES]
    assert all_minutes(engine) == minutes


def test_the_backends_role_cannot_run_the_trim(engine: Engine, backend: Engine) -> None:  # noqa: F811
    put(engine, 1, ago(100))
    put(engine, 2, ago(0))
    let_refresh_policy_run(engine)
    before = everything(engine)
    with pytest.raises(ProgrammingError, match="permission denied|must be owner"):
        trim(backend)
    assert everything(engine) == before
