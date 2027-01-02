"""Per-minute aggregated readings endpoint (S-118, fixed in S-135).

On SQLite the S-135 cases stand a plain ``reading_minutes`` table in for the continuous
aggregate; the TimescaleDB case runs only when TANKAPI_TEST_DATABASE_URL is set (S-098).

TEST DATA ONLY. Every customer, tank, device and reading here is made up.
Example Co (7) has tank 71 and Sample Ltd (8) tank 81.
"""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta, timezone

import access_tokens
import pytest
from conftest import POSTGRES
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from test_alarm_thresholds import add
from test_reading_samples import LEVEL, MINUTE, level, refresh_minutes, scan
from test_store import store

from tankapi import auth, session
from tankapi.db import AssignmentRow, CustomerRow, DeviceRow, PlantRow, TankRow
from tankapi.main import app
from tankapi.reading_minutes import MAX_MINUTES, MAX_RANGE_S
from tankapi.records import Quality

EXAMPLE, SAMPLE = 7, 8
DEVICE_A, DEVICE_B = "DEV-A", "DEV-B"
T = datetime(2026, 11, 28, 10, 0, 0, tzinfo=UTC)
STAFF = access_tokens.bearer(**{auth.GROUPS_CLAIM: ["service"], "sub": "staff-1"})
NOT_FOUND = {"detail": "not found"}
SIGNAL_1, SIGNAL_2 = 1001, 2001
# The aggregate's columns as migration 0009 makes them, as a plain SQLite table.
SQLITE_MINUTES = (
    "CREATE TABLE reading_minutes (device_id VARCHAR(64), minute DATETIME, signal_id BIGINT,"
    " samples BIGINT, good_samples BIGINT, worst_quality SMALLINT, min_value BIGINT,"
    " max_value BIGINT, avg_value FLOAT, true_samples BIGINT)"
)
INSERT_MINUTE = text(
    "INSERT INTO reading_minutes VALUES (:device_id, :minute, :signal_id, 60, 59, 1,"
    " :n, :n + 10, :n + 5.5, 0)"
)


def customer(customer_id: int) -> dict[str, str]:
    claims = {auth.GROUPS_CLAIM: ["operator"], auth.CUSTOMER_CLAIM: str(customer_id)}
    return access_tokens.bearer(**claims)


@pytest.fixture
def site(engine: Engine) -> Engine:
    # Create customers, plants, tanks
    add(engine, *(CustomerRow(id=c, name=f"Customer {c}") for c in (EXAMPLE, SAMPLE)))
    add(engine, *(PlantRow(id=c, customer_id=c, name="Plant A") for c in (EXAMPLE, SAMPLE)))
    add(engine, *(TankRow(id=n, plant_id=n // 10, name="Tank 1") for n in (71, 81)))

    # Create devices
    add(engine, DeviceRow(device_id=DEVICE_A), DeviceRow(device_id=DEVICE_B))

    # Assign devices to tanks
    t_unix = int(T.timestamp())
    add(
        engine,
        AssignmentRow(device_id=DEVICE_A, tank_id=71, valid_from_unix_s=t_unix - 3600),
        AssignmentRow(device_id=DEVICE_B, tank_id=81, valid_from_unix_s=t_unix - 3600),
    )
    return engine


@pytest.fixture
def client(site: Engine) -> Iterator[TestClient]:
    app.dependency_overrides[session.get_engine] = lambda: site
    app.dependency_overrides[auth.get_settings] = access_tokens.settings
    yield TestClient(app)
    app.dependency_overrides.clear()


def minutes_query(
    client: TestClient,
    tank: int = 71,
    headers: dict = STAFF,
    start: datetime | None = None,
    end: datetime | None = None,
    **params,
):
    if start is None:
        start = T
    if end is None:
        end = T + timedelta(hours=1)
    query = {
        "start_time": start.isoformat(),
        "end_time": end.isoformat(),
    } | params
    return client.get(f"/v1/tanks/{tank}/readings/minutes", params=query, headers=headers)


def test_empty_response_for_tank_with_no_data(client) -> None:
    response = minutes_query(client)
    assert response.status_code == 200
    data = response.json()
    assert data["tank_id"] == 71
    assert data["minutes"] == []
    assert data["more"] is False


def test_response_structure_with_all_fields(site, client) -> None:
    # No reading_minutes on SQLite unless a test makes one: the answer is empty.
    response = minutes_query(client)
    assert response.status_code == 200
    data = response.json()
    assert "tank_id" in data
    assert "start_time" in data
    assert "end_time" in data
    assert "minutes" in data
    assert "more" in data


def test_bad_time_range_inverted_returns_422(client) -> None:
    response = minutes_query(client, start=T + timedelta(hours=1), end=T)
    assert response.status_code == 422


def test_bad_time_range_too_wide_returns_422(client) -> None:
    response = minutes_query(client, start=T, end=T + timedelta(seconds=MAX_RANGE_S + 1))
    assert response.status_code == 422


def test_bad_limit_returns_422(client) -> None:
    response = minutes_query(client, limit=MAX_MINUTES + 1)
    assert response.status_code == 422
    response = minutes_query(client, limit=0)
    assert response.status_code == 422


def test_unknown_tank_returns_404(client) -> None:
    response = minutes_query(client, tank=999)
    assert response.status_code == 404
    assert response.json() == NOT_FOUND


def test_another_customer_tank_returns_404(site, client) -> None:
    # Customer 7 tries to read tank 81 (customer 8)
    response = minutes_query(client, tank=81, headers=customer(EXAMPLE))
    assert response.status_code == 404
    assert response.json() == NOT_FOUND


def test_service_can_read_any_tank(site, client) -> None:
    response = minutes_query(client, tank=71, headers=STAFF)
    assert response.status_code == 200
    response = minutes_query(client, tank=81, headers=STAFF)
    assert response.status_code == 200


def test_customer_can_read_their_own_tank(site, client) -> None:
    response = minutes_query(client, tank=71, headers=customer(EXAMPLE))
    assert response.status_code == 200


def test_operator_can_read(site, client) -> None:
    response = minutes_query(client, tank=71, headers=customer(EXAMPLE))
    assert response.status_code == 200


def test_maintenance_role_can_read(site, client) -> None:
    claims = {auth.GROUPS_CLAIM: ["maintenance"], auth.CUSTOMER_CLAIM: str(EXAMPLE)}
    headers = access_tokens.bearer(**claims)
    response = minutes_query(client, tank=71, headers=headers)
    assert response.status_code == 200


def test_admin_role_can_read(site, client) -> None:
    claims = {auth.GROUPS_CLAIM: ["admin"], auth.CUSTOMER_CLAIM: str(EXAMPLE)}
    headers = access_tokens.bearer(**claims)
    response = minutes_query(client, tank=71, headers=headers)
    assert response.status_code == 200


def test_post_method_not_allowed(client) -> None:
    response = client.post("/v1/tanks/71/readings/minutes", headers=STAFF)
    assert response.status_code == 405


def test_bad_iso_datetime_returns_422(client) -> None:
    response = client.get(
        "/v1/tanks/71/readings/minutes",
        params={"start_time": "not-a-datetime", "end_time": "2026-11-28T11:00:00+00:00"},
        headers=STAFF,
    )
    assert response.status_code == 422


def test_response_includes_time_range_in_response(client) -> None:
    response = minutes_query(client)
    data = response.json()
    # Pydantic serializes UTC datetimes with Z, not +00:00
    assert "2026-11-28T10:00:00" in data["start_time"]
    assert "2026-11-28T11:00:00" in data["end_time"]


def aggregate(engine: Engine, *rows: tuple[str, datetime, int]) -> None:
    """A stand-in reading_minutes with one row per (device, minute, signal)."""
    with engine.begin() as db:
        db.execute(text(SQLITE_MINUTES))
        for n, (device, minute, signal) in enumerate(rows):
            # SQLite's DATETIME text, in UTC, as SQLAlchemy writes it.
            stamp = minute.astimezone(UTC).strftime("%Y-%m-%d %H:%M:%S.%f")
            db.execute(
                INSERT_MINUTE, {"device_id": device, "minute": stamp, "signal_id": signal, "n": n}
            )


def listed(response) -> list[tuple[str, int]]:
    assert response.status_code == 200
    return [(row["minute"], row["signal_id"]) for row in response.json()["minutes"]]


def at(minutes: int) -> str:
    return (T + timedelta(minutes=minutes)).isoformat().replace("+00:00", "Z")


def test_stored_rows_are_returned_with_every_field(site, client) -> None:
    aggregate(site, (DEVICE_A, T, SIGNAL_1))
    response = minutes_query(client)
    assert response.json()["minutes"] == [
        {
            "minute": at(0),
            "signal_id": SIGNAL_1,
            "samples": 60,
            "good_samples": 59,
            "worst_quality": 1,
            "min_value": 0,
            "max_value": 10,
            "avg_value": 5.5,
            "true_samples": 0,
        }
    ]
    assert response.json()["more"] is False


def test_rows_are_newest_first_then_by_signal(site, client) -> None:
    aggregate(
        site,
        (DEVICE_A, T + timedelta(minutes=1), SIGNAL_2),
        (DEVICE_A, T, SIGNAL_1),
        (DEVICE_A, T + timedelta(minutes=1), SIGNAL_1),
    )
    assert listed(minutes_query(client)) == [
        (at(1), SIGNAL_1),
        (at(1), SIGNAL_2),
        (at(0), SIGNAL_1),
    ]


def test_start_is_included_and_end_excluded(site, client) -> None:
    aggregate(site, *((DEVICE_A, T + timedelta(minutes=m), SIGNAL_1) for m in (-1, 0, 5, 6)))
    response = minutes_query(client, end=T + timedelta(minutes=6))
    assert listed(response) == [(at(5), SIGNAL_1), (at(0), SIGNAL_1)]


def test_limit_keeps_the_newest_and_sets_more(site, client) -> None:
    aggregate(site, *((DEVICE_A, T + timedelta(minutes=m), SIGNAL_1) for m in range(3)))
    response = minutes_query(client, limit=2)
    assert listed(response) == [(at(2), SIGNAL_1), (at(1), SIGNAL_1)]
    assert response.json()["more"] is True
    assert minutes_query(client, limit=3).json()["more"] is False


def test_another_tanks_device_is_not_returned(site, client) -> None:
    aggregate(site, (DEVICE_A, T, SIGNAL_1), (DEVICE_B, T, SIGNAL_2))
    assert listed(minutes_query(client, tank=71)) == [(at(0), SIGNAL_1)]
    assert listed(minutes_query(client, tank=81)) == [(at(0), SIGNAL_2)]


def test_a_range_with_another_offset_reads_the_same_minutes(site, client) -> None:
    aggregate(site, (DEVICE_A, T, SIGNAL_1))
    india = timezone(timedelta(hours=5, minutes=30))
    response = minutes_query(
        client, start=T.astimezone(india), end=T.astimezone(india) + timedelta(minutes=1)
    )
    assert listed(response) == [(at(0), SIGNAL_1)]


def test_a_time_without_timezone_returns_422(client) -> None:
    naive = T.replace(tzinfo=None)
    assert minutes_query(client, start=naive, end=naive + timedelta(hours=1)).status_code == 422


def test_a_broken_aggregate_is_an_error_not_an_empty_answer(site, client) -> None:
    with site.begin() as db:
        db.execute(text("CREATE TABLE reading_minutes (device_id VARCHAR(64))"))
    with pytest.raises(OperationalError):
        minutes_query(client)


@pytest.mark.parametrize("dialect", [POSTGRES])
def test_the_timescale_aggregate_is_served(engine: Engine, client) -> None:
    add(engine, DeviceRow(device_id="TS-1"))
    add(engine, AssignmentRow(device_id="TS-1", tank_id=71, valid_from_unix_s=MINUTE - 60))
    store(
        engine,
        (scan(0, MINUTE, level(Quality.GOOD, 10)), scan(1, MINUTE + 1, level(Quality.GOOD, 20))),
    )
    refresh_minutes(engine)

    start = datetime.fromtimestamp(MINUTE, UTC)
    response = minutes_query(client, start=start, end=start + timedelta(minutes=1))
    assert [
        (row["signal_id"], row["samples"], row["min_value"], row["max_value"], row["avg_value"])
        for row in response.json()["minutes"]
    ] == [(LEVEL, 2, 10, 20, 15.0)]


def move_device_a(engine: Engine, after_s: int) -> None:
    """DEV-A leaves Example Co's tank 71 for Sample Ltd's tank 81, ``after_s`` past T."""
    moved = int(T.timestamp()) + after_s
    with Session(engine) as db, db.begin():
        old = db.scalars(select(AssignmentRow).where(AssignmentRow.device_id == DEVICE_A)).one()
        old.valid_to_unix_s = moved
        db.flush()
        db.add(AssignmentRow(device_id=DEVICE_A, tank_id=81, valid_from_unix_s=moved))


def test_a_moved_device_gives_each_tank_only_its_own_minutes(site, client) -> None:
    move_device_a(site, after_s=150)
    aggregate(site, *((DEVICE_A, T + timedelta(minutes=m), SIGNAL_1) for m in range(5)))
    old = minutes_query(client, tank=71, headers=customer(EXAMPLE))
    new = minutes_query(client, tank=81, headers=customer(SAMPLE))
    assert listed(old) == [(at(1), SIGNAL_1), (at(0), SIGNAL_1)]
    assert listed(new) == [(at(4), SIGNAL_1), (at(3), SIGNAL_1)]


def test_the_limit_counts_only_the_tanks_own_minutes(site, client) -> None:
    move_device_a(site, after_s=120)
    aggregate(site, *((DEVICE_A, T + timedelta(minutes=m), SIGNAL_1) for m in range(5)))
    response = minutes_query(client, limit=2)
    assert listed(response) == [(at(1), SIGNAL_1), (at(0), SIGNAL_1)]
    assert response.json()["more"] is False


def test_overlapping_assignments_are_refused(site, client) -> None:
    t_unix = int(T.timestamp())
    add(
        site,
        AssignmentRow(
            device_id=DEVICE_A, tank_id=81, valid_from_unix_s=t_unix, valid_to_unix_s=t_unix + 60
        ),
    )
    assert minutes_query(client).status_code == 500
