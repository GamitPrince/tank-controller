"""The running count of a device's scans per UTC day (S-190), on SQLite and PostgreSQL.

``test_limits.py`` has the limits themselves. TEST DATA ONLY: every name and value is made up.
"""

import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import pytest
from alembic import command
from conftest import POSTGRES, alembic_config
from sqlalchemy import Engine, create_engine, event, select, text
from sqlalchemy.orm import Session

from tankapi import limits
from tankapi.db import (
    AssignmentRow,
    CustomerRow,
    DailyScanCountRow,
    DeviceRow,
    PlantRow,
    ScanRow,
    TankRow,
)
from tankapi.records import Quality, Reading, ScanRecord
from tankapi.sample_time import SECONDS_PER_DAY, day_start
from tankapi.store import store_message
from tankapi.trim import SCANS_DAYS, _devices, _trim_timed_scans

ON_BOTH = pytest.mark.postgres

# 29 Dec 2026, 00:00 UTC.
DAY = 1_798_502_400
NEXT_DAY = DAY + SECONDS_PER_DAY
READINGS = (Reading(1001, Quality.GOOD, 20, 12_000),)


def scan(sequence: int, t: int | None, device: str = "DEV-A") -> ScanRecord:
    return ScanRecord(device, 1, bytes(16), sequence, 1000 * sequence, t is not None, t, READINGS)


def store(engine: Engine, *scans: ScanRecord) -> None:
    with Session(engine) as session:
        store_message(session, scans, archive_key="raw/k")


def counts(engine: Engine) -> dict[tuple[str, int], int]:
    with Session(engine) as session:
        rows = session.scalars(select(DailyScanCountRow))
        return {(row.device_id, row.day_start_unix_s): row.scans for row in rows}


def stored(engine: Engine) -> dict[tuple[str, int], int]:
    """The same figures, counted from the scans."""
    with Session(engine) as session:
        query = select(ScanRow.device_id, ScanRow.unix_time_s).where(ScanRow.time_known)
        return Counter((device, day_start(t)) for device, t in session.execute(query))


@ON_BOTH
def test_each_new_scan_is_counted_once_on_its_own_day(engine: Engine) -> None:
    # Over midnight, one of unknown time, and one twice in the same message.
    message = [scan(1, NEXT_DAY - 1), scan(2, NEXT_DAY), scan(3, NEXT_DAY + 1), scan(4, None)]
    store(engine, *message, message[2])
    assert counts(engine) == {("DEV-A", DAY): 1, ("DEV-A", NEXT_DAY): 2}

    store(engine, *message)
    store(engine, message[0], scan(5, NEXT_DAY - 2))
    store(engine, scan(1, DAY, "DEV-B"))
    assert counts(engine) == {("DEV-A", DAY): 2, ("DEV-A", NEXT_DAY): 2, ("DEV-B", DAY): 1}
    assert counts(engine) == stored(engine)


@ON_BOTH
def test_a_message_that_fails_is_not_counted(engine: Engine) -> None:
    def fail(_session: Session, _scans: object) -> None:
        raise RuntimeError("alarms failed")

    store(engine, scan(1, DAY))
    with Session(engine) as session, pytest.raises(RuntimeError, match="alarms failed"):
        store_message(session, [scan(2, DAY)], then=fail)
    assert counts(engine) == stored(engine) == {("DEV-A", DAY): 1}


@pytest.mark.parametrize("dialect", [POSTGRES])
def test_messages_stored_at_the_same_time_are_all_counted(engine: Engine) -> None:
    """Each message lies over midnight, half of them the other way round, and comes twice."""

    def send(number: int) -> None:
        pair = [scan(2 * number, NEXT_DAY - 1), scan(2 * number + 1, NEXT_DAY)]
        store(engine, *(pair if number % 2 else pair[::-1]))

    with ThreadPoolExecutor(8) as pool:
        # Reading the results raises what a thread raised, such as a deadlock.
        list(pool.map(send, range(60)))
    list(map(send, range(60)))
    assert counts(engine) == stored(engine) == {("DEV-A", DAY): 60, ("DEV-A", NEXT_DAY): 60}


@pytest.fixture
def plants(engine: Engine, monkeypatch: pytest.MonkeyPatch) -> Engine:
    """Plant 1 with tanks 1 (DEV-A, DEV-B) and 2 (DEV-C), plant 2 with tank 3 (DEV-D).
    DEV-E was on tank 1 until noon."""
    monkeypatch.setattr(limits, "server_now", lambda: float(DAY + 50_000))
    on_tank = {"DEV-A": 1, "DEV-B": 1, "DEV-C": 2, "DEV-D": 3, "DEV-E": 1}
    with Session(engine) as session, session.begin():
        session.add(CustomerRow(id=1, name="Example Co"))
        session.flush()
        session.add_all(PlantRow(id=n, customer_id=1, name=f"Plant {n}") for n in (1, 2))
        session.flush()
        session.add_all(TankRow(id=n, plant_id=1 + n // 3, name=f"Tank {n}") for n in (1, 2, 3))
        session.add_all(DeviceRow(device_id=device) for device in on_tank)
        session.flush()
        for device, tank in on_tank.items():
            end = DAY + 43_200 if device == "DEV-E" else None
            session.add(
                AssignmentRow(
                    device_id=device, tank_id=tank, valid_from_unix_s=0, valid_to_unix_s=end
                )
            )
    return engine


@ON_BOTH
def test_a_tank_and_a_plant_add_up_their_own_devices(plants: Engine) -> None:
    for number, device in enumerate(["DEV-A", "DEV-B", "DEV-C", "DEV-D", "DEV-E"], start=1):
        # As many scans today as the device's number, and always 7 yesterday.
        store(plants, *(scan(n, DAY + n, device) for n in range(number)))
        store(plants, *(scan(100 + n, DAY - 1 - n, device) for n in range(7)))

    with Session(plants) as session:
        assert [limits.count_tank_records_today(session, n) for n in (1, 2, 3)] == [3, 3, 4]
        assert [limits.count_plant_records_today(session, n) for n in (1, 2, 9)] == [6, 4, 0]


@ON_BOTH
def test_the_check_never_reads_the_scans(plants: Engine) -> None:
    store(plants, scan(1, DAY))
    asked: list[str] = []
    event.listen(plants, "before_cursor_execute", lambda *call: asked.append(call[2]))
    with Session(plants) as session:
        assert limits.check_tank_limit(session, 1)[1] == 1
        assert limits.check_plant_limit(session, 1)[1] == 1
    assert asked
    assert not [statement for statement in asked if "scan_records" in statement]


@ON_BOTH
def test_the_trim_drops_the_counts_with_the_scans(engine: Engine) -> None:
    today = day_start(int(time.time()))
    limit = today - SCANS_DAYS * SECONDS_PER_DAY
    for number, t in enumerate([limit - SECONDS_PER_DAY, limit - 1, limit, today]):
        store(engine, scan(number, t), scan(number, t, "DEV-B"))
    with Session(engine) as session:
        assert list(_devices(session)) == ["DEV-A", "DEV-B"]
        with session.begin():
            _trim_timed_scans(session, "DEV-A", ScanRow.device_id == "DEV-A")
    kept = counts(engine)
    assert {day for device, day in kept if device == "DEV-A"} == {limit, today}
    assert len([day for device, day in kept if device == "DEV-B"]) == 3


@ON_BOTH
def test_the_migration_counts_what_is_stored_already(database_url: str) -> None:
    config = alembic_config(database_url)
    command.upgrade(config, "0017")
    engine = create_engine(database_url)
    row = (
        "INSERT INTO scan_records (device_id, signal_list_version, boot_id, sequence, uptime_ms,"
        " time_known, unix_time_s) VALUES (:device, 1, :boot, :sequence, 0, :known, :t)"
    )
    scans = [("DEV-A", t) for t in (0, NEXT_DAY - 1, NEXT_DAY, NEXT_DAY + 5, None)]
    scans.append(("DEV-B", NEXT_DAY))
    try:
        with engine.begin() as db:
            for sequence, (device, t) in enumerate(scans):
                values = {"device": device, "boot": bytes(16), "sequence": sequence, "t": t}
                db.execute(text(row), values | {"known": t is not None})
        expected = {
            ("DEV-A", 0): 1,
            ("DEV-A", DAY): 1,
            ("DEV-A", NEXT_DAY): 2,
            ("DEV-B", NEXT_DAY): 1,
        }
        for _ in range(2):
            command.upgrade(config, "0018")
            assert counts(engine) == stored(engine) == expected
            command.downgrade(config, "0017")
        with engine.connect() as db:
            assert db.scalar(text("SELECT count(*) FROM scan_records")) == len(scans)
    finally:
        engine.dispose()
