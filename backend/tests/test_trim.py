"""What the trim deletes and what it never deletes (S-186), on SQLite and PostgreSQL.

``test_trim_timescale.py`` has the slices and the minutes. The trim runs only against the
throwaway database of the fixtures. TEST DATA ONLY: every name and value here is made up.
"""

import logging
import time
from collections.abc import Iterator
from datetime import UTC, datetime
from io import StringIO
from threading import Thread

import cbor2
import pytest
from alembic import command
from alembic.config import Config
from conftest import ALEMBIC_INI, POSTGRES, SQLITE, let_refresh_policy_run
from sqlalchemy import Engine, create_engine, func, inspect, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from test_alarm_recording import TOPIC, events, site  # noqa: F401  (a fixture)
from test_alarm_recording import scan as message
from test_alarm_thresholds import add

from tankapi import trim as module
from tankapi.auth import Caller, Role
from tankapi.db import AlarmEventRow, Base, SampleRow, ScanRow, UntimedReadingRow
from tankapi.ingest import Accepted, ingest_message
from tankapi.latest import get_latest
from tankapi.liveness import Liveness, StaleRules
from tankapi.raw_archive import archive_key
from tankapi.records import Quality, Reading, ScanRecord
from tankapi.store import NewScans, store_message
from tankapi.trim import Trimmed, TrimRefused, trim

DAY_S = 86_400
# Longer than a test takes, so that a row "just inside" a limit stays inside.
SOON_S = 60
BOOT = bytes(range(16))
SERVICE = Caller(subject="test", role=Role.SERVICE, customer_id=None, limit=None)
NOTHING = Trimmed(0, 0, 0, 0)
ON_BOTH = pytest.mark.postgres
ROW_BY_ROW = pytest.mark.parametrize("dialect", [SQLITE, POSTGRES])


def ago(days: float) -> int:
    return int(time.time()) - int(days * DAY_S)


def key(device: str = "DEV-A", arrived: float | None = None) -> str:
    return archive_key(device, b"message", time.time() if arrived is None else arrived)


def put(
    engine: Engine,
    sequence: int,
    t: int | None,
    archived: str | None | bool = True,
    device: str = "DEV-A",
    then: NewScans | None = None,
) -> None:
    """Store one scan of two readings, archived today unless told otherwise."""
    readings = (
        Reading(1001, Quality.GOOD, 20, 100 + sequence),
        Reading(2001, Quality.FAULT, 0, None),
    )
    record = ScanRecord(device, 1, BOOT, sequence, sequence, t is not None, t, readings)
    with Session(engine) as session:
        given = key(device) if archived is True else archived or None
        store_message(session, [record], then=then, archive_key=given)


def kept(engine: Engine, device: str = "DEV-A") -> list[int]:
    query = select(ScanRow.sequence).where(ScanRow.device_id == device)
    with Session(engine) as session:
        return list(session.scalars(query.order_by(ScanRow.sequence)))


def kept_readings(engine: Engine) -> list[int]:
    """The sequence of each scan whose two readings with a known time are there."""
    query = select(SampleRow.sequence).group_by(SampleRow.sequence).having(func.count() == 2)
    with Session(engine) as session:
        return sorted(session.scalars(query))


def kept_untimed(engine: Engine) -> list[int]:
    query = select(ScanRow.sequence).join(
        UntimedReadingRow, UntimedReadingRow.scan_record_id == ScanRow.id
    )
    with Session(engine) as session:
        found = sorted(session.scalars(query))
    assert found[::2] == found[1::2]
    return found[::2]


def everything(engine: Engine) -> dict[str, list]:
    with engine.connect() as db:
        return {
            name: sorted(map(repr, db.execute(select(table))))
            for name, table in Base.metadata.tables.items()
        }


def run(engine: Engine, days: int = module.READINGS_DAYS) -> Trimmed:
    """One trim, after the refresh of the minutes that it needs on TimescaleDB."""
    # Not whether TimescaleDB is there: CI's server has it in every new database.
    if inspect(engine).has_table("reading_minutes"):
        let_refresh_policy_run(engine)
    return trim(engine, days)


@pytest.fixture
def event(site: Engine) -> Engine:  # noqa: F811
    """A database with a threshold, so that an alarm event can refer to a scan."""
    return site


def refer_to(engine: Engine, sequence: int) -> None:
    """An alarm event judged from this scan."""
    with Session(engine) as session:
        scan_id = session.scalar(select(ScanRow.id).where(ScanRow.sequence == sequence))
    fields = {"state": "cannot_evaluate", "reason": "time_unknown", "limit_value": 1}
    add(engine, AlarmEventRow(threshold_id=1, scan_record_id=scan_id, deadband=0, **fields))


@ON_BOTH
def test_a_timed_scan_goes_after_30_days(engine: Engine) -> None:
    put(engine, 1, ago(40))
    put(engine, 2, ago(30) - 1)
    put(engine, 3, ago(30) + SOON_S)
    put(engine, 4, ago(0))

    assert run(engine) == Trimmed(0, 0, timed_scans=2, untimed_scans=0)
    assert kept(engine) == [3, 4]
    # Their readings stay for 90 days.
    assert kept_readings(engine) == [1, 2, 3, 4]


@ON_BOTH
def test_an_old_scan_stays_while_something_needs_it(event: Engine) -> None:
    put(event, 1, ago(50), archived=None)
    put(event, 2, ago(49))
    refer_to(event, 2)
    put(event, 3, ago(48))
    # The newest with a known time, twice in one second, and then the newest of all.
    newest = ago(40)
    put(event, 4, newest)
    put(event, 5, newest)
    put(event, 6, newest - 1)
    # A device of its own has a newest scan of its own.
    put(event, 7, ago(60), device="DEV-B")

    assert run(event) == Trimmed(0, 0, timed_scans=1, untimed_scans=0)
    assert kept(event) == [1, 2, 4, 5, 6]
    assert kept(event, "DEV-B") == [7]


@ON_BOTH
def test_a_scan_from_the_future_does_not_push_out_the_newest_one(engine: Engine) -> None:
    put(engine, 1, ago(41))
    put(engine, 2, ago(40))
    put(engine, 3, ago(-3000))
    put(engine, 4, None)

    run(engine)
    assert kept(engine) == [2, 3, 4]


@ON_BOTH
def test_an_untimed_scan_goes_with_its_readings_90_days_after_it_came(event: Engine) -> None:
    today = int(time.time()) // DAY_S * DAY_S
    # It may have come at the end of its day, so the day after counts.
    put(event, 1, None, key(arrived=today - 91 * DAY_S))
    put(event, 2, None, key(arrived=today - 90 * DAY_S))
    put(event, 3, None, archived=None)
    put(event, 4, None, key(arrived=today - 200 * DAY_S))
    refer_to(event, 4)
    put(event, 5, None, key(arrived=today - 200 * DAY_S))
    # Keys that this device's archive never gives: their day is not known.
    day = datetime.fromtimestamp(today - 200 * DAY_S, UTC)
    strange = ["raw/k", key("DEV-B", today - 200 * DAY_S), "raw/DEV-A/2020/13/45/x.cbor"]
    strange += [f"raw/DEV-A/{day:%Y-%m-%d}/x.cbor", f"old/DEV-A/{day:%Y/%m/%d}/x.cbor"]
    for sequence, name in enumerate(strange, start=6):
        put(event, sequence, None, name)
    # The newest of the device.
    put(event, 11, None, key(arrived=today - 200 * DAY_S))

    assert run(event) == Trimmed(0, 0, timed_scans=0, untimed_scans=2)
    assert kept(event) == kept_untimed(event) == [2, 3, 4, 6, 7, 8, 9, 10, 11]


@pytest.fixture
def plain(dialect: str, database_url: str, request: pytest.FixtureRequest) -> Iterator[Engine]:
    """SQLite, and PostgreSQL as without TimescaleDB: the printed script makes plain tables."""
    if dialect == SQLITE:
        yield request.getfixturevalue("engine")
        return
    output = StringIO()
    config = Config(ALEMBIC_INI, output_buffer=output)
    config.set_main_option("sqlalchemy.url", database_url)
    command.upgrade(config, "head", sql=True)
    engine = create_engine(database_url)
    with engine.execution_options(isolation_level="AUTOCOMMIT").connect() as db:
        db.exec_driver_sql(output.getvalue())
    yield engine
    engine.dispose()


@ROW_BY_ROW
@pytest.mark.parametrize("days", [90, 45])
def test_readings_go_row_by_row_after_the_limit(plain: Engine, days: int) -> None:
    put(plain, 1, ago(days) - 1)
    put(plain, 2, ago(days) + SOON_S)
    put(plain, 3, ago(0))

    assert run(plain, days) == Trimmed(0, readings=2, timed_scans=2, untimed_scans=0)
    assert kept_readings(plain) == [2, 3]


@ROW_BY_ROW
def test_a_scan_that_is_not_archived_holds_the_readings_back(
    plain: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    held = ago(100)
    put(plain, 1, held - 1)
    put(plain, 2, held, archived=None, device="DEV-B")
    put(plain, 3, held)
    put(plain, 4, held + 1)

    assert run(plain).readings == 2
    assert kept_readings(plain) == [2, 3, 4]
    [error] = [r.getMessage() for r in caplog.records if r.levelno == logging.ERROR]
    assert "DEV-B is not in the raw archive" in error
    assert f"{datetime.fromtimestamp(held, UTC)}" in error


@ON_BOTH
def test_an_unarchived_scan_within_the_limit_is_no_error(
    engine: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    put(engine, 1, ago(89), archived=None)
    put(engine, 2, None, archived=None)
    run(engine)
    assert not [r for r in caplog.records if r.levelno == logging.ERROR]


def fill(engine: Engine, device: str) -> None:
    today = int(time.time()) // DAY_S * DAY_S
    put(engine, 1, ago(100), device=device)
    put(engine, 2, None, key(device, today - 100 * DAY_S), device=device)
    put(engine, 3, ago(0), device=device)


@ON_BOTH
def test_a_second_run_deletes_nothing(engine: Engine) -> None:
    fill(engine, "DEV-A")
    first = run(engine)
    assert (first.timed_scans, first.untimed_scans) == (1, 1)
    assert first.slices + first.readings > 0
    after = everything(engine)

    assert run(engine) == NOTHING
    assert everything(engine) == after


@ON_BOTH
def test_the_next_run_finishes_one_that_stopped_half_way(
    engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    fill(engine, "DEV-A")
    fill(engine, "DEV-B")
    whole = module._trim_untimed_scans

    def stops(session: Session, device_id: str, deletable: object) -> int:
        done = whole(session, device_id, deletable)
        if device_id == "DEV-B":
            raise ConnectionError("the run stops here")
        return done

    monkeypatch.setattr(module, "_trim_untimed_scans", stops)
    with pytest.raises(ConnectionError):
        run(engine)
    # One device is done, the other as it was: never a scan without its untimed readings.
    assert (kept(engine), kept(engine, "DEV-B")) == ([3], [1, 2, 3])
    assert kept_untimed(engine) == [2]

    monkeypatch.undo()
    assert run(engine) == Trimmed(0, 0, timed_scans=1, untimed_scans=1)
    assert (kept(engine), kept(engine, "DEV-B")) == ([3], [3])


@ON_BOTH
def test_a_message_waits_for_the_trim_to_end(
    engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Its scan is old and not archived, and comes when the trim has already looked."""
    old = ago(100)
    put(engine, 1, old)
    put(engine, 2, ago(0))
    late = Thread(target=put, args=(engine, 3, old, None))
    look = module._archived_limit

    def look_then_store(session: Session, limit: int) -> int:
        found = look(session, limit)
        late.start()
        late.join(0.5)
        assert late.is_alive()
        return found

    monkeypatch.setattr(module, "_archived_limit", look_then_store)
    run(engine)
    late.join(10)
    assert kept_readings(engine) == [2, 3]


@ON_BOTH
def test_the_trim_waits_for_a_message_being_stored(engine: Engine) -> None:
    old = ago(100)
    put(engine, 1, old)
    put(engine, 2, ago(0))
    if engine.dialect.name == POSTGRES:
        let_refresh_policy_run(engine)
    trimming = Thread(target=trim, args=(engine,))

    def trim_meanwhile(_session: Session, _scans: object) -> None:
        trimming.start()
        trimming.join(0.5)
        assert trimming.is_alive()

    put(engine, 3, old, archived=None, then=trim_meanwhile)
    trimming.join(10)
    assert not trimming.is_alive()
    assert kept_readings(engine) == [1, 2, 3]


@pytest.mark.parametrize("dialect", [POSTGRES])
def test_the_trim_gives_up_when_a_message_never_ends(
    engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    fill(engine, "DEV-A")
    let_refresh_policy_run(engine)
    before = everything(engine)
    _, lock = module.HOLD_NEW_SCANS[POSTGRES]
    soon = ("SET LOCAL lock_timeout = '200ms'", lock)
    monkeypatch.setitem(module.HOLD_NEW_SCANS, POSTGRES, soon)

    with engine.begin() as db:
        db.execute(text("LOCK TABLE scan_records IN ROW EXCLUSIVE MODE"))
        with pytest.raises(OperationalError, match="lock timeout"):
            trim(engine)
    assert everything(engine) == before


@ON_BOTH
def test_a_device_silent_for_more_than_90_days_is_stale(engine: Engine) -> None:
    last_t = ago(120)
    put(engine, 1, last_t - 1)
    put(engine, 2, last_t)
    put(engine, 3, ago(0), device="DEV-B")
    run(engine)
    assert kept_readings(engine) == [3]

    with Session(engine) as session:
        found = get_latest(session, SERVICE, time.time(), StaleRules(), "DEV-A")
    assert (found.device, found.last_t, found.values) == (Liveness.STALE, last_t, [])


@ON_BOTH
def test_a_duplicate_of_a_deleted_scan_changes_nothing_that_is_shown(site: Engine) -> None:  # noqa: F811
    start = ago(40)

    def send(sequence: int, value: int, t: int) -> Accepted:
        payload = cbor2.dumps([message(sequence, value, t)])
        with Session(site) as session:
            return ingest_message(session, TOPIC, payload, time.time, archive=Archive())

    # Raised, cleared, and one that changes no alarm.
    for sequence, value in enumerate((19_000, 10_000, 10_100)):
        send(sequence, value, start + sequence)
    send(3, 10_200, ago(0))
    assert run(site) == Trimmed(0, 0, timed_scans=1, untimed_scans=0)
    # The two that the alarm events came from are still there.
    assert kept(site) == [0, 1, 3]
    alarms = events(site)
    assert [state for state, *_ in alarms] == ["high", "normal"]
    before = everything(site)

    # Its value is another one, so a second reading would show.
    assert send(2, 19_900, start + 2) == Accepted(stored=1, skipped=0)
    after = everything(site)
    # The scan's row is back, and with it the count of its day (S-190), until the next trim.
    for table in ("scan_records", "daily_scan_counts"):
        assert after.pop(table) != before.pop(table)
    assert after == before

    send(4, 10_200, ago(0))
    assert run(site).timed_scans == 1
    assert kept(site) == [0, 1, 3, 4]


class Archive:
    def put(self, key: str, payload: bytes) -> None:
        """The key is all that the trim looks at."""


@ON_BOTH
def test_main_trims_the_database_that_the_environment_names(
    engine: Engine, database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    fill(engine, "DEV-A")
    if engine.dialect.name == POSTGRES:
        let_refresh_policy_run(engine)
    monkeypatch.setenv(module.ENV_DATABASE_URL, database_url)
    # As env.example leaves it: empty, so 90 days.
    monkeypatch.setenv(module.ENV_READINGS_DAYS, "")
    before = everything(engine)
    monkeypatch.setenv(module.ENV_READINGS_DAYS, "0")
    with pytest.raises(TrimRefused, match="0 days"):
        module.main()
    assert everything(engine) == before

    monkeypatch.setenv(module.ENV_READINGS_DAYS, "")
    done = module.main()
    assert (done.timed_scans, done.untimed_scans) == (1, 1)
    assert kept_readings(engine) == [3]
