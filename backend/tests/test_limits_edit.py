"""Who may set a plant's or tank's limits over HTTP (S-120, S-203).

TEST DATA ONLY. Every customer, plant and tank here is made up.
"""

from collections.abc import Iterator

import access_tokens
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from test_claim import add, person

from tankapi import auth, session
from tankapi.db import CustomerRow, PlantRow, TankRow
from tankapi.limits import DEFAULT_MAX_DEVICES, DEFAULT_MAX_RECORDS_PER_DAY
from tankapi.main import app

CUSTOMER_ID, OTHER_CUSTOMER_ID = 10, 20
PLANT_ID, TANK_ID = 100, 101
BODY = {"max_devices": 5, "max_records_per_day": 90_000}
DEFAULTS = {
    "max_devices": DEFAULT_MAX_DEVICES,
    "max_records_per_day": DEFAULT_MAX_RECORDS_PER_DAY,
}

pytestmark = [
    pytest.mark.postgres,
    pytest.mark.parametrize(
        "route", [f"/v1/plants/{PLANT_ID}/limits", f"/v1/tanks/{TANK_ID}/limits"]
    ),
]


@pytest.fixture
def client(engine: Engine) -> Iterator[TestClient]:
    add(engine, CustomerRow(id=CUSTOMER_ID, name="TestCorp"))
    add(engine, PlantRow(id=PLANT_ID, customer_id=CUSTOMER_ID, name="Plant A"))
    add(engine, TankRow(id=TANK_ID, plant_id=PLANT_ID, name="Tank 1"))
    app.dependency_overrides[session.get_engine] = lambda: engine
    app.dependency_overrides[auth.get_settings] = access_tokens.settings
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_the_admin_sets_limits_and_every_role_reads_them(client, route: str) -> None:
    response = client.post(route, json=BODY, headers=person("admin"))
    assert (response.status_code, response.json()) == (200, BODY)
    for role in ("operator", "maintenance", "admin"):
        assert client.get(route, headers=person(role)).json() == BODY


@pytest.mark.parametrize("role", ["operator", "maintenance", "service"])
def test_no_other_role_sets_limits(client, route: str, role: str) -> None:
    assert client.post(route, json=BODY, headers=person(role)).status_code == 403
    assert client.get(route, headers=person("admin")).json() == DEFAULTS


def test_another_customers_admin_is_refused(client, route: str) -> None:
    other = person("admin", OTHER_CUSTOMER_ID)
    assert client.post(route, json=BODY, headers=other).status_code == 403
    assert client.get(route, headers=other).status_code == 403
    assert client.get(route, headers=person("admin")).json() == DEFAULTS
