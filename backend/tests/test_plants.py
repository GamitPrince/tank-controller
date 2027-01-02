"""The caller's plants and tanks over HTTP (S-213).

TEST DATA ONLY. Every customer, plant, tank and device here is made up.
"""

from collections.abc import Iterator

import access_tokens
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, event, select
from sqlalchemy.orm import Session
from test_claim import add, person

from tankapi import auth, session
from tankapi.db import AssignmentRow, AuditRow, CustomerRow, DeviceRow, PlantRow, TankRow
from tankapi.main import app
from tankapi.plants import MAX_TANKS

OURS, THEIRS, EMPTY = 10, 20, 30
CLAIMED, MOVED = 1_000, 2_000
ROUTE = "/v1/plants"

pytestmark = pytest.mark.postgres


def tank(tank_id: int, *device_ids: str) -> dict:
    return {"id": tank_id, "name": f"Tank {tank_id}", "device_ids": list(device_ids)}


NORTH = {
    "id": 1,
    "customer_id": OURS,
    "name": "North",
    "tanks": [tank(11, "DEV-A"), tank(12), tank(13, "DEV-C", "DEV-D")],
}
NO_TANKS = {"id": 3, "customer_id": OURS, "name": "A new plant", "tanks": []}
OTHER = {"id": 2, "customer_id": THEIRS, "name": "North", "tanks": [tank(21, "DEV-B")]}


@pytest.fixture
def client(engine: Engine) -> Iterator[TestClient]:
    """DEV-A moved from tank 12 to 11, and DEV-B from our tank 12 to the other customer."""
    add(engine, *(CustomerRow(id=c, name=f"Customer {c}") for c in (OURS, THEIRS, EMPTY)))
    plants = ((1, OURS, "North"), (2, THEIRS, "North"), (3, OURS, "A new plant"))
    add(engine, *(PlantRow(id=p, customer_id=c, name=name) for p, c, name in plants))
    # Not in the order of the answer.
    add(engine, *(TankRow(id=t, plant_id=t // 10, name=f"Tank {t}") for t in (21, 13, 12, 11)))
    add(engine, *(DeviceRow(device_id=f"DEV-{letter}") for letter in "ABCDE"))
    stays = [("DEV-A", 12, MOVED), ("DEV-B", 12, MOVED), ("DEV-E", 12, MOVED)]
    stays += [("DEV-A", 11, None), ("DEV-B", 21, None), ("DEV-D", 13, None), ("DEV-C", 13, None)]
    add(
        engine,
        *(
            AssignmentRow(
                device_id=device,
                tank_id=tank_id,
                valid_from_unix_s=CLAIMED if end else MOVED,
                valid_to_unix_s=end,
            )
            for device, tank_id, end in stays
        ),
    )
    app.dependency_overrides[session.get_engine] = lambda: engine
    app.dependency_overrides[auth.get_settings] = access_tokens.settings
    yield TestClient(app)
    app.dependency_overrides.clear()


def read(client: TestClient, role: str = "operator", customer: int = OURS, **params) -> dict:
    response = client.get(ROUTE, params=params, headers=person(role, customer))
    assert response.status_code == 200
    return response.json()


def audited(engine: Engine) -> list[AuditRow]:
    with Session(engine) as db:
        return list(db.scalars(select(AuditRow)))


@pytest.mark.parametrize("role", ["operator", "maintenance", "admin"])
def test_each_role_sees_its_own_customers_plants_only(client, engine, role: str) -> None:
    assert read(client, role) == {"plants": [NORTH, NO_TANKS], "more": False}
    assert read(client, role, THEIRS) == {"plants": [OTHER], "more": False}
    assert audited(engine) == []


@pytest.mark.parametrize("customer", [EMPTY, 999])
def test_a_customer_without_plants_gets_an_empty_list(client, customer: int) -> None:
    assert read(client, customer=customer) == {"plants": [], "more": False}


def test_service_sees_every_plant_and_is_recorded(client, engine) -> None:
    # The customer in the token of our own staff is ignored.
    assert read(client, "service", limit=9) == {"plants": [NORTH, NO_TANKS, OTHER], "more": False}
    (entry,) = audited(engine)
    assert (entry.role, entry.method, entry.route) == ("service", "GET", ROUTE)
    assert (entry.query, entry.status) == ('{"limit": "9"}', 200)


def test_a_claimed_device_moves_in_the_list(client) -> None:
    claim = client.post("/v1/devices/DEV-A/claim", json={"tank_id": 12}, headers=person("admin"))
    assert claim.status_code == 200
    assert read(client)["plants"][0]["tanks"][:2] == [tank(11), tank(12, "DEV-A")]


def test_the_limit_counts_tanks_and_a_plant_without_any(client) -> None:
    assert read(client, limit=2) == {
        "plants": [NORTH | {"tanks": NORTH["tanks"][:2]}],
        "more": True,
    }
    assert read(client, limit=3) == {"plants": [NORTH], "more": True}
    assert read(client, limit=4) == {"plants": [NORTH, NO_TANKS], "more": False}


@pytest.mark.parametrize("limit", [0, MAX_TANKS + 1, "all"])
def test_a_limit_out_of_range_is_refused(client, limit) -> None:
    response = client.get(ROUTE, params={"limit": limit}, headers=person("operator"))
    assert response.status_code == 422


def test_a_full_list_takes_two_queries(client, engine) -> None:
    add(engine, *(TankRow(id=t, plant_id=3, name=f"Tank {t}") for t in range(100, 100 + MAX_TANKS)))
    statements: list[str] = []
    event.listen(engine, "before_cursor_execute", lambda *args: statements.append(args[2]))
    body = read(client)
    assert sum(len(plant["tanks"]) for plant in body["plants"]) == MAX_TANKS
    assert body["more"] is True
    assert len([sql for sql in statements if sql.startswith("SELECT")]) == 2


def test_no_token_is_refused_and_the_route_reads_only(client) -> None:
    assert client.get(ROUTE).status_code == 401
    assert client.post(ROUTE, headers=person("admin")).status_code == 405
