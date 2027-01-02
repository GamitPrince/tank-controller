"""The settings change-log endpoint (S-108).

TEST DATA ONLY. Every customer, tank, person and value here is made up.
Example Co (7) has tank 71 and Sample Ltd (8) tank 81.
"""

from collections.abc import Iterator

import access_tokens
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session
from test_alarm_thresholds import add

from tankapi import auth, session
from tankapi.config_change_history import MAX_CHANGES, MAX_RANGE_MS
from tankapi.db import AuditRow, ConfigChangeRow, CustomerRow, PlantRow, TankRow
from tankapi.main import app

EXAMPLE, SAMPLE = 7, 8
T = 1_763_683_200_000  # Unix milliseconds
STAFF = access_tokens.bearer(**{auth.GROUPS_CLAIM: ["service"], "sub": "staff-1"})
NOT_FOUND = {"detail": "not found"}


def member(customer_id: int, role: str = "operator") -> dict[str, str]:
    claims = {auth.GROUPS_CLAIM: [role], auth.CUSTOMER_CLAIM: str(customer_id)}
    return access_tokens.bearer(**claims)


def change(
    row_id: int,
    at: int,
    tank_id: int = 71,
    kind: str = "alarm_threshold",
    before: str | None = None,
    after: str | None = '{"limit": 12000}',
    before_row_id: int | None = None,
    after_row_id: int | None = 1,
) -> ConfigChangeRow:
    """One recorded change; by default a created alarm threshold on tank 71."""
    return ConfigChangeRow(
        id=row_id,
        at_unix_ms=at,
        subject="admin-1",
        role="admin",
        tank_id=tank_id,
        kind=kind,
        before_row_id=before_row_id,
        after_row_id=after_row_id,
        before=before,
        after=after,
    )


@pytest.fixture
def site(engine: Engine) -> Engine:
    add(engine, *(CustomerRow(id=c, name=f"Customer {c}") for c in (EXAMPLE, SAMPLE)))
    add(engine, *(PlantRow(id=c, customer_id=c, name="Plant A") for c in (EXAMPLE, SAMPLE)))
    add(engine, *(TankRow(id=n, plant_id=n // 10, name="Tank 1") for n in (71, 81)))
    return engine


@pytest.fixture
def client(site: Engine) -> Iterator[TestClient]:
    app.dependency_overrides[session.get_engine] = lambda: site
    app.dependency_overrides[auth.get_settings] = access_tokens.settings
    yield TestClient(app)
    app.dependency_overrides.clear()


def log(client: TestClient, tank: int = 71, headers: dict = STAFF, **params):
    query = {"from": T, "to": T + 3_600_000} | params
    return client.get(f"/v1/tanks/{tank}/config-changes", params=query, headers=headers)


def ids(response) -> list[int]:
    assert response.status_code == 200, response.text
    return [item["id"] for item in response.json()["changes"]]


def test_an_empty_log_is_an_empty_list(client) -> None:
    response = log(client)
    expected = {"tank_id": 71, "from": T, "to": T + 3_600_000, "changes": [], "more": False}
    assert (response.status_code, response.json()) == (200, expected)


def test_changes_come_newest_first_with_both_kinds(site, client) -> None:
    add(
        site,
        change(1, T + 10, kind="alarm_threshold"),
        change(2, T + 20, kind="level_configuration", after='{"max_height_mm": 5000}'),
    )
    data = log(client).json()
    assert [item["id"] for item in data["changes"]] == [2, 1]
    assert data["changes"][0] == {
        "id": 2,
        "at": T + 20,
        "subject": "admin-1",
        "role": "admin",
        "kind": "level_configuration",
        "plant_id": None,
        "before_row_id": None,
        "after_row_id": 1,
        "before": None,
        "after": {"max_height_mm": 5000},
    }


def test_changes_at_one_millisecond_keep_the_order_recorded(site, client) -> None:
    add(site, change(1, T + 5), change(2, T + 5))
    assert ids(log(client)) == [2, 1]


def test_only_the_range_and_this_tank_are_returned(site, client) -> None:
    add(
        site,
        change(1, T - 1),
        change(2, T),
        change(3, T + 3_599_999),
        change(4, T + 3_600_000),
        change(5, T + 10, tank_id=81),
    )
    assert ids(log(client)) == [3, 2]


def test_limit_keeps_the_newest_and_says_there_is_more(site, client) -> None:
    add(site, *(change(n, T + n) for n in range(1, 6)))
    response = log(client, limit=2)
    assert ids(response) == [5, 4]
    assert response.json()["more"] is True
    assert log(client, limit=5).json()["more"] is False


def test_a_created_change_has_a_null_before(site, client) -> None:
    add(site, change(1, T + 1))
    row = log(client).json()["changes"][0]
    assert (row["before"], row["before_row_id"]) == (None, None)
    assert (row["after"], row["after_row_id"]) == ({"limit": 12000}, 1)


def test_a_removal_has_a_null_after(site, client) -> None:
    removed = change(
        1, T + 1, before='{"limit": 12000}', before_row_id=3, after=None, after_row_id=None
    )
    add(site, removed)
    row = log(client).json()["changes"][0]
    assert (row["before"], row["before_row_id"]) == ({"limit": 12000}, 3)
    assert (row["after"], row["after_row_id"]) == (None, None)


def test_before_and_after_are_parsed_to_json(site, client) -> None:
    add(
        site, change(1, T + 1, before='{"limit": 11000}', before_row_id=2, after='{"limit": 12000}')
    )
    row = log(client).json()["changes"][0]
    assert row["before"] == {"limit": 11000}
    assert row["after"] == {"limit": 12000}


def test_a_customer_sees_their_own_tank(site, client) -> None:
    add(site, change(1, T + 1))
    assert ids(log(client, headers=member(EXAMPLE))) == [1]


@pytest.mark.parametrize("role", ["operator", "maintenance", "admin"])
def test_each_allowed_role_can_read(site, client, role) -> None:
    add(site, change(1, T + 1))
    assert ids(log(client, headers=member(EXAMPLE, role))) == [1]


@pytest.mark.parametrize("tank", [81, 999])
def test_another_customers_tank_answers_as_an_unknown_one(site, client, tank) -> None:
    add(site, change(1, T + 1, tank_id=81))
    response = log(client, tank=tank, headers=member(EXAMPLE))
    assert (response.status_code, response.json()) == (404, NOT_FOUND)


def test_an_unknown_tank_is_not_found_for_service(client) -> None:
    response = log(client, tank=999)
    assert (response.status_code, response.json()) == (404, NOT_FOUND)


def test_service_sees_any_tank_and_is_audited_with_the_tank(site, client) -> None:
    add(site, change(1, T + 1, tank_id=81))
    assert ids(log(client, tank=81, limit=10)) == [1]
    with Session(site) as db:
        [entry] = db.scalars(select(AuditRow)).all()
    assert entry.route == "/v1/tanks/{tank_id}/config-changes"
    assert (entry.device_id, entry.status) == (None, 200)


def test_a_customer_request_is_not_audited(site, client) -> None:
    log(client, headers=member(EXAMPLE))
    with Session(site) as db:
        assert db.scalars(select(AuditRow)).all() == []


@pytest.mark.parametrize(
    "tank, params",
    [
        ("x", {}),
        (0, {}),
        (71, {"to": T}),  # from >= to
        (71, {"to": T + MAX_RANGE_MS + 1}),
        (71, {"from": -1}),
        (71, {"limit": 0}),
        (71, {"limit": MAX_CHANGES + 1}),
        (71, {"limit": "many"}),
        (71, {"from": None}),
    ],
)
def test_bad_parameters_are_refused(client, tank, params) -> None:
    query = {"from": T, "to": T + 3_600_000} | params
    query = {name: value for name, value in query.items() if value is not None}
    response = client.get(f"/v1/tanks/{tank}/config-changes", params=query, headers=STAFF)
    assert response.status_code == 422


def test_the_widest_range_is_accepted(client) -> None:
    assert log(client, to=T + MAX_RANGE_MS).status_code == 200


def test_no_token_is_refused(client) -> None:
    assert log(client, headers={}).status_code == 401


def test_the_route_reads_only(client) -> None:
    assert client.post("/v1/tanks/71/config-changes", headers=STAFF).status_code == 405
