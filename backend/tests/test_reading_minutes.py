"""Per-minute aggregated readings endpoint (S-118).

TEST DATA ONLY. Every customer, tank, device and reading here is made up.
Example Co (7) has tank 71 and Sample Ltd (8) tank 81.
"""

from datetime import UTC, datetime, timedelta
from collections.abc import Iterator

import access_tokens
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import Session

from test_alarm_thresholds import add

from tankapi import auth, session
from tankapi.reading_minutes import MAX_RANGE_S, MAX_MINUTES
from tankapi.db import (
    AssignmentRow,
    CustomerRow,
    DeviceRow,
    PlantRow,
    TankRow,
)
from tankapi.main import app

EXAMPLE, SAMPLE = 7, 8
DEVICE_A, DEVICE_B = "DEV-A", "DEV-B"
T = datetime(2026, 11, 28, 10, 0, 0, tzinfo=UTC)
STAFF = access_tokens.bearer(**{auth.GROUPS_CLAIM: ["service"], "sub": "staff-1"})
NOT_FOUND = {"detail": "not found"}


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
    add(engine,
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
    **params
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
    # On SQLite, reading_minutes doesn't exist, so we expect empty response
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
    response = client.post(f"/v1/tanks/71/readings/minutes", headers=STAFF)
    assert response.status_code == 405


def test_bad_iso_datetime_returns_422(client) -> None:
    response = client.get(
        f"/v1/tanks/71/readings/minutes",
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
