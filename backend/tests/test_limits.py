"""Tests for per-plant and per-tank quota enforcement (S-120)."""

from collections.abc import Iterator
from datetime import UTC, datetime

import cbor2
import pytest
from sqlalchemy import Engine
from sqlalchemy.orm import Session

from tankapi import limits
from tankapi.db import AssignmentRow, CustomerRow, DeviceRow, PlantRow, TankRow
from tankapi.ingest import Accepted, Refused, ingest_message
from tankapi.limits import (
    DEFAULT_MAX_DEVICES,
    DEFAULT_MAX_RECORDS_PER_DAY,
    check_plant_limit,
    check_tank_limit,
    count_plant_records_today,
    count_tank_records_today,
    get_plant_limits,
    get_tank_limits,
    set_plant_limits,
    set_tank_limits,
)
from tankapi.records import ScanRecord
from tankapi.store import store_message


@pytest.fixture
def session(engine: Engine) -> Iterator[Session]:
    """A session on the test engine, rolled back after the test."""
    with Session(engine) as db:
        yield db


@pytest.fixture
def customer(session: Session) -> CustomerRow:
    """Create a test customer."""
    cust = CustomerRow(name="test-customer")
    session.add(cust)
    session.commit()
    return cust


@pytest.fixture
def plant(session: Session, customer: CustomerRow) -> PlantRow:
    """Create a test plant."""
    plant_row = PlantRow(customer_id=customer.id, name="test-plant")
    session.add(plant_row)
    session.commit()
    return plant_row


@pytest.fixture
def tank(session: Session, plant: PlantRow) -> TankRow:
    """Create a test tank."""
    tank_row = TankRow(plant_id=plant.id, name="test-tank")
    session.add(tank_row)
    session.commit()
    return tank_row


@pytest.fixture
def device_on_tank(session: Session, tank: TankRow) -> str:
    """Create a device assigned to the tank."""
    device_id = "test-device-001"
    dev = DeviceRow(device_id=device_id)
    session.add(dev)
    now = int(datetime.now(UTC).timestamp())
    assign = AssignmentRow(device_id=device_id, tank_id=tank.id, valid_from_unix_s=now)
    session.add(assign)
    session.commit()
    return device_id


def test_get_plant_limits_default(session: Session, plant: PlantRow) -> None:
    """Unset plant limits return defaults."""
    limits = get_plant_limits(session, plant.id)
    assert limits["max_devices"] == DEFAULT_MAX_DEVICES
    assert limits["max_records_per_day"] == DEFAULT_MAX_RECORDS_PER_DAY


def test_set_and_get_plant_limits(session: Session, plant: PlantRow) -> None:
    """Set plant limits and retrieve them."""
    set_plant_limits(session, plant.id, 100, 50000)
    session.commit()
    limits = get_plant_limits(session, plant.id)
    assert limits["max_devices"] == 100
    assert limits["max_records_per_day"] == 50000


def test_get_tank_limits_default(session: Session, tank: TankRow) -> None:
    """Unset tank limits return defaults."""
    limits = get_tank_limits(session, tank.id)
    assert limits["max_devices"] == DEFAULT_MAX_DEVICES
    assert limits["max_records_per_day"] == DEFAULT_MAX_RECORDS_PER_DAY


def test_set_and_get_tank_limits(session: Session, tank: TankRow) -> None:
    """Set tank limits and retrieve them."""
    set_tank_limits(session, tank.id, 50, 25000)
    session.commit()
    limits = get_tank_limits(session, tank.id)
    assert limits["max_devices"] == 50
    assert limits["max_records_per_day"] == 25000


def test_check_plant_limit_ok(session: Session, plant: PlantRow) -> None:
    """Plant limit not exceeded."""
    set_plant_limits(session, plant.id, 100, 1000)
    session.commit()
    is_ok, current, limit = check_plant_limit(session, plant.id)
    assert is_ok
    assert current == 0
    assert limit == 1000


def test_check_tank_limit_ok(session: Session, tank: TankRow) -> None:
    """Tank limit not exceeded."""
    set_tank_limits(session, tank.id, 50, 500)
    session.commit()
    is_ok, current, limit = check_tank_limit(session, tank.id)
    assert is_ok
    assert current == 0
    assert limit == 500


def test_ingest_allows_unassigned_device(engine: Engine) -> None:
    """Unassigned device bypasses quota check and ingest is accepted."""
    device_id = "unassigned-device"
    with Session(engine) as db, db.begin():
        db.add(DeviceRow(device_id=device_id))
    topic = f"tank/{device_id}/records"
    scan = {
        "v": 1,
        "dev": device_id,
        "sl": 1,
        "boot": bytes(16),
        "seq": 0,
        "up": 0,
        "tk": False,
        "r": [{"id": 1001, "q": 3, "age": 1}],
    }
    with Session(engine) as db:
        result = ingest_message(db, topic, cbor2.dumps([scan]))
    assert isinstance(result, Accepted)


def test_ingest_rejects_over_tank_limit(
    session: Session, engine: Engine, device_on_tank: str, tank: TankRow
) -> None:
    """Ingest rejects when tank's daily record limit exceeded."""
    set_tank_limits(session, tank.id, 100, 2)  # Only 2 records per day
    session.commit()
    now = int(datetime.now(UTC).timestamp())
    scan1 = ScanRecord(
        device_id=device_on_tank,
        signal_list_version=1,
        boot_id=b"\x00" * 16,
        sequence=1,
        uptime_ms=1000,
        time_known=True,
        unix_time_s=now,
        readings=(),
    )
    scan2 = ScanRecord(
        device_id=device_on_tank,
        signal_list_version=1,
        boot_id=b"\x00" * 16,
        sequence=2,
        uptime_ms=2000,
        time_known=True,
        unix_time_s=now,
        readings=(),
    )
    store_message(session, (scan1, scan2))
    session.commit()
    topic = f"tank/{device_on_tank}/records"
    new_scan = {
        "v": 1,
        "dev": device_on_tank,
        "sl": 1,
        "boot": bytes(16),
        "seq": 3,
        "up": 3000,
        "tk": False,
        "r": [{"id": 1001, "q": 3, "age": 1}],
    }
    with Session(engine) as db:
        result = ingest_message(db, topic, cbor2.dumps([new_scan]))
    assert isinstance(result, Refused)
    assert "tank quota exceeded" in result.reason


def test_ingest_rejects_over_plant_limit(
    session: Session, engine: Engine, device_on_tank: str, plant: PlantRow, tank: TankRow
) -> None:
    """Ingest rejects when plant's daily record limit exceeded."""
    set_plant_limits(session, plant.id, 100, 2)  # Only 2 records per day
    session.commit()
    now = int(datetime.now(UTC).timestamp())
    scan1 = ScanRecord(
        device_id=device_on_tank,
        signal_list_version=1,
        boot_id=b"\x00" * 16,
        sequence=1,
        uptime_ms=1000,
        time_known=True,
        unix_time_s=now,
        readings=(),
    )
    scan2 = ScanRecord(
        device_id=device_on_tank,
        signal_list_version=1,
        boot_id=b"\x00" * 16,
        sequence=2,
        uptime_ms=2000,
        time_known=True,
        unix_time_s=now,
        readings=(),
    )
    store_message(session, (scan1, scan2))
    session.commit()
    topic = f"tank/{device_on_tank}/records"
    new_scan = {
        "v": 1,
        "dev": device_on_tank,
        "sl": 1,
        "boot": bytes(16),
        "seq": 3,
        "up": 3000,
        "tk": False,
        "r": [{"id": 1001, "q": 3, "age": 1}],
    }
    with Session(engine) as db:
        result = ingest_message(db, topic, cbor2.dumps([new_scan]))
    assert isinstance(result, Refused)
    assert "plant quota exceeded" in result.reason


def test_count_plant_records_today(
    session: Session, plant: PlantRow, tank: TankRow, device_on_tank: str
) -> None:
    """Count records stored today for all tanks in a plant."""
    now = int(datetime.now(UTC).timestamp())
    scan1 = ScanRecord(
        device_id=device_on_tank,
        signal_list_version=1,
        boot_id=b"\x00" * 16,
        sequence=1,
        uptime_ms=1000,
        time_known=True,
        unix_time_s=now,
        readings=(),
    )
    scan2 = ScanRecord(
        device_id=device_on_tank,
        signal_list_version=1,
        boot_id=b"\x00" * 16,
        sequence=2,
        uptime_ms=2000,
        time_known=True,
        unix_time_s=now,
        readings=(),
    )
    store_message(session, (scan1, scan2))
    session.commit()
    count = count_plant_records_today(session, plant.id)
    assert count == 2


def test_count_tank_records_today(session: Session, tank: TankRow, device_on_tank: str) -> None:
    """Count records stored today for a tank."""
    now = int(datetime.now(UTC).timestamp())
    scan1 = ScanRecord(
        device_id=device_on_tank,
        signal_list_version=1,
        boot_id=b"\x00" * 16,
        sequence=1,
        uptime_ms=1000,
        time_known=True,
        unix_time_s=now,
        readings=(),
    )
    scan2 = ScanRecord(
        device_id=device_on_tank,
        signal_list_version=1,
        boot_id=b"\x00" * 16,
        sequence=2,
        uptime_ms=2000,
        time_known=True,
        unix_time_s=now,
        readings=(),
    )
    store_message(session, (scan1, scan2))
    session.commit()
    count = count_tank_records_today(session, tank.id)
    assert count == 2


# 29 Dec 2026, 00:00 UTC. At 19:00 UTC it is already 30 Dec in India.
DAY_START = 1_798_502_400
NEXT_DAY = DAY_START + 86_400


def _store_scan(session: Session, device_id: str, sequence: int, unix_time_s: int) -> None:
    scan = ScanRecord(
        device_id=device_id,
        signal_list_version=1,
        boot_id=b"\x00" * 16,
        sequence=sequence,
        uptime_ms=1000 * sequence,
        time_known=True,
        unix_time_s=unix_time_s,
        readings=(),
    )
    store_message(session, (scan,))
    session.commit()


@pytest.mark.parametrize(
    ("now", "counted"),
    [
        (DAY_START, 2),
        (DAY_START + 19 * 3600, 2),
        (NEXT_DAY - 1, 2),
        (NEXT_DAY, 0),
    ],
)
def test_the_day_starts_at_midnight_utc(
    session: Session,
    plant: PlantRow,
    tank: TankRow,
    device_on_tank: str,
    monkeypatch: pytest.MonkeyPatch,
    now: int,
    counted: int,
) -> None:
    """The server clock's UTC day decides, whatever the computer's own time zone (S-188)."""
    monkeypatch.setattr(limits, "server_now", lambda: float(now))
    for sequence, t in enumerate([DAY_START - 1, DAY_START, NEXT_DAY - 1]):
        _store_scan(session, device_on_tank, sequence, t)
    set_tank_limits(session, tank.id, 100, 2)
    set_plant_limits(session, plant.id, 100, 2)
    session.commit()

    within_limit = counted < 2
    assert check_tank_limit(session, tank.id) == (within_limit, counted, 2)
    assert check_plant_limit(session, plant.id) == (within_limit, counted, 2)
