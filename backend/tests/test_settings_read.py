"""Reading a tank's thresholds and level configuration (S-216).

TEST DATA ONLY. Every customer, tank, person and number here is made up.
Example Co (7) has tank 71; Sample Ltd (8) has tank 81, which has nothing set.
"""

from collections.abc import Iterator

import access_tokens
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session
from test_alarm_history import EXAMPLE, SAMPLE, T
from test_alarm_thresholds import add, threshold
from test_level_config import POINTS, RANGE, chained, config
from test_threshold_edit import person, seed, staff

from tankapi import auth, level_config_edit, session, threshold_edit
from tankapi.db import AuditRow, CustomerRow, PlantRow, TankRow
from tankapi.level import CALCULATION_VERSION
from tankapi.main import app

pytestmark = pytest.mark.postgres

THRESHOLDS = "/v1/tanks/{}/alarm-thresholds"
LEVEL = "/v1/tanks/{}/level-configuration"
ROUTES = [THRESHOLDS, LEVEL]
NOW = T + 50


@pytest.fixture
def site(engine: Engine) -> Engine:
    """Tank 71 has a closed, a current and a future row of each setting."""
    add(engine, *(CustomerRow(id=c, name=f"Customer {c}") for c in (EXAMPLE, SAMPLE)))
    add(engine, *(PlantRow(id=c, customer_id=c, name="Plant A") for c in (EXAMPLE, SAMPLE)))
    add(engine, *(TankRow(id=n, plant_id=n // 10, name="Tank 1") for n in (71, 81)))
    seed(
        engine,
        threshold(1, start=T - 200, end=T - 100, tank_id=71, limit_value=17_000),
        threshold(2, start=T - 100, end=NOW + 10, tank_id=71),
        threshold(3, start=NOW + 10, tank_id=71, limit_value=19_000),
        config(1, 71, 1, T - 200, T - 100),
        config(2, 71, 2, T - 100),
    )
    add(engine, *chained(1, POINTS), *chained(2, POINTS))
    return engine


@pytest.fixture
def client(site: Engine, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    for module in (threshold_edit, level_config_edit):
        monkeypatch.setattr(module, "now_ms", lambda: NOW * 1_000 + 250)
    app.dependency_overrides[session.get_engine] = lambda: site
    app.dependency_overrides[auth.get_settings] = access_tokens.settings
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.mark.parametrize("role", ["operator", "maintenance", "admin"])
def test_every_role_reads_what_is_in_force_now(client, role) -> None:
    thresholds = client.get(THRESHOLDS.format(71), headers=person(role))
    level = client.get(LEVEL.format(71), headers=person(role))

    assert thresholds.status_code == 200, thresholds.text
    assert thresholds.json() == {
        "thresholds": [
            {
                "id": 2,
                "valid_from": T - 100,
                "measure": "signal",
                "signal_id": 1001,
                "direction": "high",
                "alarm_class": "warning",
                "limit": 18_000,
                "deadband": 200,
            }
        ]
    }
    assert level.status_code == 200, level.text
    assert level.json() == {
        "configuration": RANGE
        | {
            "id": 2,
            "version": 2,
            "valid_from": T - 100,
            "calculation_version": CALCULATION_VERSION,
            "points": [{"height_mm": h, "volume_l": v} for h, v in POINTS],
        }
    }


def test_nothing_set_is_an_empty_answer(client) -> None:
    own = person("operator", SAMPLE)

    assert client.get(THRESHOLDS.format(81), headers=own).json() == {"thresholds": []}
    assert client.get(LEVEL.format(81), headers=own).json() == {"configuration": None}


@pytest.mark.parametrize("route", ROUTES)
def test_another_customers_tank_is_as_unknown(client, route) -> None:
    other = client.get(route.format(71), headers=person("admin", SAMPLE))
    unknown = client.get(route.format(99), headers=person("admin", SAMPLE))

    assert (other.status_code, other.json()) == (404, unknown.json())
    assert unknown.status_code == 404


@pytest.mark.parametrize("route", ROUTES)
def test_a_request_without_a_token_is_refused(client, route) -> None:
    assert client.get(route.format(71)).status_code == 401


def test_service_reads_any_tank_and_is_recorded(site, client) -> None:
    responses = [client.get(route.format(71), headers=staff()) for route in ROUTES]

    assert [response.status_code for response in responses] == [200, 200]
    with Session(site) as db:
        assert len(db.scalars(select(AuditRow)).all()) == 2
