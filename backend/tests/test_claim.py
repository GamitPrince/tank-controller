"""Tests for device claim flow (S-119).

TEST DATA ONLY. Customer and tank here are made up.
"""

from collections.abc import Iterator

import access_tokens
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from tankapi import auth, session
from tankapi.claim import claim_device
from tankapi.db import AssignmentRow, CustomerRow, DeviceRow, PlantRow, TankRow
from tankapi.main import app

# Test data constants.
CUSTOMER_ID = 10
PLANT_ID = 100
TANK_ID = 101


def add(engine: Engine, *rows):
    """Add rows to the database."""
    with Session(engine) as db:
        db.add_all(rows)
        db.commit()


def person(role: str = "admin", customer_id: int = CUSTOMER_ID) -> dict[str, str]:
    """Create auth headers for a test user."""
    claims = {auth.GROUPS_CLAIM: [role], auth.CUSTOMER_CLAIM: str(customer_id)}
    return access_tokens.bearer(**claims)


@pytest.fixture
def site(engine: Engine) -> Engine:
    """Set up test database with customer, plant, and tank."""
    add(
        engine,
        CustomerRow(id=CUSTOMER_ID, name="TestCorp"),
        PlantRow(id=PLANT_ID, customer_id=CUSTOMER_ID, name="Plant A"),
        TankRow(id=TANK_ID, plant_id=PLANT_ID, name="Tank 1"),
    )
    return engine


def test_claim_device_creates_device_and_assignment(site: Engine) -> None:
    """Device is created and assigned to tank."""
    with Session(site) as db:
        result = claim_device(db, "device-1", TANK_ID, CUSTOMER_ID)
        db.commit()

    assert result["device_id"] == "device-1"
    assert result["tank_id"] == TANK_ID

    with Session(site) as db:
        device = db.scalar(select(DeviceRow).where(DeviceRow.device_id == "device-1"))
        assert device is not None

        assignment = db.scalar(
            select(AssignmentRow).where(
                AssignmentRow.device_id == "device-1",
                AssignmentRow.tank_id == TANK_ID,
                AssignmentRow.valid_to_unix_s.is_(None),
            )
        )
        assert assignment is not None


def test_claim_device_is_idempotent(site: Engine) -> None:
    """Claiming same device to same tank twice succeeds (idempotent)."""
    with Session(site) as db:
        result1 = claim_device(db, "device-2", TANK_ID, CUSTOMER_ID)
        db.commit()

    with Session(site) as db:
        result2 = claim_device(db, "device-2", TANK_ID, CUSTOMER_ID)
        db.commit()

    assert result1 == result2

    with Session(site) as db:
        assignments = db.scalars(
            select(AssignmentRow).where(
                AssignmentRow.device_id == "device-2",
                AssignmentRow.valid_to_unix_s.is_(None),
            )
        ).all()
    assert len(assignments) == 1


def test_claim_device_to_different_tank_closes_old_assignment(site: Engine) -> None:
    """Moving device to different tank closes old assignment."""
    # Create a second tank.
    with Session(site) as db:
        tank2 = TankRow(id=102, plant_id=PLANT_ID, name="Tank 2")
        db.add(tank2)
        db.commit()

    with Session(site) as db:
        claim_device(db, "device-3", TANK_ID, CUSTOMER_ID)
        db.commit()

    with Session(site) as db:
        claim_device(db, "device-3", 102, CUSTOMER_ID)
        db.commit()

    with Session(site) as db:
        old = db.scalar(
            select(AssignmentRow).where(
                AssignmentRow.device_id == "device-3",
                AssignmentRow.tank_id == TANK_ID,
            )
        )
        assert old.valid_to_unix_s is not None

        new = db.scalar(
            select(AssignmentRow).where(
                AssignmentRow.device_id == "device-3",
                AssignmentRow.tank_id == 102,
                AssignmentRow.valid_to_unix_s.is_(None),
            )
        )
        assert new is not None


def test_claim_device_raises_on_tank_not_found(site: Engine) -> None:
    """Tank not found raises ValueError."""
    with Session(site) as db:
        with pytest.raises(ValueError, match="Tank .* not found"):
            claim_device(db, "device-4", 9999, CUSTOMER_ID)


def test_claim_device_raises_on_wrong_customer(site: Engine) -> None:
    """Customer that doesn't own tank raises ValueError."""
    with Session(site) as db:
        with pytest.raises(ValueError, match="Tank .* not found or not owned"):
            claim_device(db, "device-5", TANK_ID, 999)


@pytest.fixture
def client(site: Engine) -> Iterator[TestClient]:
    """FastAPI test client."""
    app.dependency_overrides[session.get_engine] = lambda: site
    app.dependency_overrides[auth.get_settings] = access_tokens.settings
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_endpoint_claim_succeeds_for_admin(client: TestClient) -> None:
    """POST /v1/devices/{device_id}/claim succeeds for admin."""
    response = client.post(
        f"/v1/devices/device-6/claim",
        headers=person(role="admin"),
        json={"tank_id": TANK_ID},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["device_id"] == "device-6"
    assert data["tank_id"] == TANK_ID


def test_endpoint_claim_forbidden_for_non_admin(client: TestClient) -> None:
    """Non-admin role gets 403 Forbidden."""
    response = client.post(
        f"/v1/devices/device-7/claim",
        headers=person(role="operator"),
        json={"tank_id": TANK_ID},
    )

    assert response.status_code == 403
    assert response.json() == {"detail": "forbidden"}


def test_endpoint_claim_tank_not_found(client: TestClient) -> None:
    """Tank not found returns 404."""
    response = client.post(
        f"/v1/devices/device-8/claim",
        headers=person(role="admin"),
        json={"tank_id": 9999},
    )

    assert response.status_code == 404
