"""Tests for device claim flow (S-119, S-203).

TEST DATA ONLY. Customer and tank here are made up.
"""

import threading
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor

import access_tokens
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, event, select
from sqlalchemy.orm import Session

from tankapi import auth, session
from tankapi.auth import Caller, Role
from tankapi.claim import claim_device
from tankapi.db import AssignmentRow, CustomerRow, DeviceRow, PlantRow, TankRow
from tankapi.main import app

pytestmark = pytest.mark.postgres

# Test data constants.
CUSTOMER_ID = 10
PLANT_ID = 100
TANK_ID = 101
OTHER_CUSTOMER_ID = 20
OTHER_TANK_ID = 201
RACE_TIMEOUT_S = 20
ADMIN = Caller("admin-1", Role.ADMIN, CUSTOMER_ID, None)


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
        result = claim_device(db, "device-1", TANK_ID, ADMIN)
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
        result1 = claim_device(db, "device-2", TANK_ID, ADMIN)
        db.commit()

    with Session(site) as db:
        result2 = claim_device(db, "device-2", TANK_ID, ADMIN)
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
        claim_device(db, "device-3", TANK_ID, ADMIN)
        db.commit()

    with Session(site) as db:
        claim_device(db, "device-3", 102, ADMIN)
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
    with Session(site) as db, pytest.raises(ValueError, match="Tank .* not found"):
        claim_device(db, "device-4", 9999, ADMIN)


def test_claim_device_raises_on_wrong_customer(site: Engine) -> None:
    """Customer that doesn't own tank raises ValueError."""
    with Session(site) as db, pytest.raises(ValueError, match="Tank .* not found or not owned"):
        claim_device(db, "device-5", TANK_ID, Caller("admin-2", Role.ADMIN, 999, None))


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
        "/v1/devices/device-6/claim",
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
        "/v1/devices/device-7/claim",
        headers=person(role="operator"),
        json={"tank_id": TANK_ID},
    )

    assert response.status_code == 403
    assert response.json() == {"detail": "forbidden"}


def test_endpoint_claim_tank_not_found(client: TestClient) -> None:
    """Tank not found returns 404."""
    response = client.post(
        "/v1/devices/device-8/claim",
        headers=person(role="admin"),
        json={"tank_id": 9999},
    )

    assert response.status_code == 404


@pytest.fixture
def other_site(site: Engine) -> Engine:
    """A second customer with one tank."""
    add(
        site,
        CustomerRow(id=OTHER_CUSTOMER_ID, name="OtherCorp"),
        PlantRow(id=200, customer_id=OTHER_CUSTOMER_ID, name="Plant B"),
        TankRow(id=OTHER_TANK_ID, plant_id=200, name="Tank 1"),
    )
    return site


def claim(client: TestClient, tank_id: int, customer_id: int):
    headers = person(customer_id=customer_id)
    return client.post("/v1/devices/device-9/claim", headers=headers, json={"tank_id": tank_id})


def assignments(engine: Engine) -> list[tuple[int, int, int | None]]:
    """Tank, start and end of each assignment of device-9, oldest first."""
    with Session(engine) as db:
        rows = db.scalars(select(AssignmentRow).order_by(AssignmentRow.valid_from_unix_s))
        return [(r.tank_id, r.valid_from_unix_s, r.valid_to_unix_s) for r in rows]


def test_another_customers_device_is_refused_and_stays_where_it_is(other_site, client) -> None:
    """403 without a word about the holder, who keeps the device (S-203)."""
    assert claim(client, OTHER_TANK_ID, OTHER_CUSTOMER_ID).status_code == 200
    before = assignments(other_site)

    response = claim(client, TANK_ID, CUSTOMER_ID)

    assert (response.status_code, response.json()) == (403, {"detail": "forbidden"})
    assert assignments(other_site) == before


def test_a_device_another_customer_gave_up_can_be_claimed(other_site, client) -> None:
    """The closed assignment is not touched, so its readings stay with that customer."""
    past = AssignmentRow(
        device_id="device-9", tank_id=OTHER_TANK_ID, valid_from_unix_s=1_000, valid_to_unix_s=2_000
    )
    add(other_site, DeviceRow(device_id="device-9"))
    add(other_site, past)

    assert claim(client, TANK_ID, CUSTOMER_ID).status_code == 200

    closed, current = assignments(other_site)
    assert closed == (OTHER_TANK_ID, 1_000, 2_000)
    assert (current[0], current[2]) == (TANK_ID, None)


@pytest.mark.parametrize("known", [False, True])
def test_of_two_claims_at_the_same_time_one_wins(other_site, client, known: bool) -> None:
    """Both have read that the device is free before either writes (S-203)."""
    if known:
        add(other_site, DeviceRow(device_id="device-9"))
    both_have_read = threading.Barrier(2, timeout=RACE_TIMEOUT_S)

    def wait_once(db: Session, *_: object) -> None:
        if not db.info.get("waited"):
            db.info["waited"] = True
            both_have_read.wait()

    event.listen(Session, "before_flush", wait_once)
    try:
        with client, ThreadPoolExecutor(2) as pool:
            claims = [(TANK_ID, CUSTOMER_ID), (OTHER_TANK_ID, OTHER_CUSTOMER_ID)]
            responses = list(pool.map(lambda c: claim(client, *c), claims))
    finally:
        event.remove(Session, "before_flush", wait_once)

    assert sorted(r.status_code for r in responses) == [200, 409]
    [winner] = [r.json()["tank_id"] for r in responses if r.status_code == 200]
    [loser] = [r.json() for r in responses if r.status_code == 409]
    assert loser == {"detail": "claimed at the same time; try again"}
    assert [(tank, end) for tank, _, end in assignments(other_site)] == [(winner, None)]
