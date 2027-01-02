"""A user limited to some plants or tanks, on every ``/v1`` endpoint (S-221).

TEST DATA ONLY. Every customer, plant, tank and device here is made up.

Customer 7 has plant 1 (tanks 11 and 12), plant 2 (tanks 21 and 22) and plant 3 (tank 31),
customer 8 has plant 4 (tank 41). The user is held to plant 1 and tank 21. Every tank has
its device, and DEV-M moved from tank 11 to 22 and then to 21.
"""

from collections.abc import Iterator

import access_tokens
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from test_alarm_history import event, store
from test_alarm_thresholds import add, threshold
from test_isolation import SIGNAL, assign, ingest, scan
from test_level_config_edit import BODY as LEVEL_BODY
from test_limits_edit import BODY as LIMITS_BODY
from test_threshold_edit import BODY as THRESHOLD_BODY

from tankapi import auth, session
from tankapi.db import ConfigChangeRow, CustomerRow, DeviceRow, PlantRow, TankRow
from tankapi.liveness import server_now
from tankapi.main import app

OURS, THEIRS = 7, 8
LIMIT = "plants:1 tanks:21"
PLANT_OF = {11: 1, 12: 1, 21: 2, 22: 2, 31: 3, 41: 4}
INSIDE, OUTSIDE = (11, 12, 21), (22, 31, 41)
T = 1_763_683_200
LEFT, BACK, END = T + 20, T + 40, T + 60
SCAN_TIMES = list(range(T, END, 5))
SECONDS = {"from": T, "to": END}
MILLISECONDS = {"from": T * 1000, "to": END * 1000}
ISO_TIMES = {"start_time": "2025-11-21T00:00:00Z", "end_time": "2025-11-21T00:01:00Z"}
ACKNOWLEDGE = "/v1/alarms/{event_id}/acknowledgement"
PLANT_LIMITS = "/v1/plants/{plant_id}/limits"
TANK_LIMITS = "/v1/tanks/{tank_id}/limits"
CLAIM = "/v1/devices/{device_id}/claim"

# For each endpoint: what to send, and the answer inside and outside the limit. Only an admin,
# who has no limit, changes settings or claims. 403 outside is what another customer gets there.
CASES = {
    ("get", "/v1/devices/{device_id}/readings"): (SECONDS | {"signal": SIGNAL}, 200, 404),
    ("get", "/v1/devices/{device_id}/latest"): ({}, 200, 404),
    ("get", "/v1/tanks/{tank_id}/alarms"): (SECONDS, 200, 404),
    ("get", "/v1/tanks/{tank_id}/config-changes"): (MILLISECONDS, 200, 404),
    ("get", "/v1/tanks/{tank_id}/readings/minutes"): (ISO_TIMES, 200, 404),
    ("get", "/v1/tanks/{tank_id}/level/history"): (SECONDS | {"resolution": "second"}, 200, 404),
    ("get", "/v1/tanks/{tank_id}/alarm-thresholds"): ({}, 200, 404),
    ("get", "/v1/tanks/{tank_id}/level-configuration"): ({}, 200, 404),
    ("get", TANK_LIMITS): ({}, 200, 403),
    ("post", ACKNOWLEDGE): ({}, 201, 404),
    ("put", "/v1/tanks/{tank_id}/alarm-thresholds"): (THRESHOLD_BODY, 403, 403),
    ("put", "/v1/tanks/{tank_id}/level-configuration"): (LEVEL_BODY, 403, 403),
    ("post", TANK_LIMITS): (LIMITS_BODY, 403, 403),
    ("post", PLANT_LIMITS): (LIMITS_BODY, 403, 403),
    ("post", CLAIM): ({"tank_id": 11}, 403, 403),
}
# These two have tests of their own below.
ELSEWHERE = {("get", "/v1/plants"), ("get", PLANT_LIMITS)}

pytestmark = pytest.mark.postgres


def user(limit: str = LIMIT, role: str = "operator", customer: int = OURS) -> dict[str, str]:
    claims = {auth.GROUPS_CLAIM: [role], auth.CUSTOMER_CLAIM: str(customer)}
    return access_tokens.bearer(**claims, **{auth.LIMIT_CLAIM: limit})


def staff() -> dict[str, str]:
    return access_tokens.bearer(**{auth.GROUPS_CLAIM: ["service"], auth.LIMIT_CLAIM: None})


@pytest.fixture
def client(engine: Engine) -> Iterator[TestClient]:
    add(engine, *(CustomerRow(id=c, name=f"Customer {c}") for c in (OURS, THEIRS)))
    owners = {1: OURS, 2: OURS, 3: OURS, 4: THEIRS}
    add(engine, *(PlantRow(id=p, customer_id=c, name=f"Plant {p}") for p, c in owners.items()))
    add(engine, *(TankRow(id=t, plant_id=p, name=f"Tank {t}") for t, p in PLANT_OF.items()))
    devices = [f"DEV-{tank}" for tank in PLANT_OF] + ["DEV-M"]
    add(engine, *(DeviceRow(device_id=device) for device in devices))
    for device in devices:
        ingest(engine, device, [scan(device, seq, t) for seq, t in enumerate(SCAN_TIMES)])
    for tank in PLANT_OF:
        assign(engine, f"DEV-{tank}", tank, T)
        # The alarm of each tank has the tank's number in its ID, far from the scans' own IDs.
        add(engine, threshold(tank, start=T, tank_id=tank))
        store(engine, *event(1000 + tank, T + 1, threshold_id=tank))
    for tank, start, end in ((11, T, LEFT), (22, LEFT, BACK), (21, BACK, None)):
        assign(engine, "DEV-M", tank, start, end)
    app.dependency_overrides[session.get_engine] = lambda: engine
    app.dependency_overrides[auth.get_settings] = access_tokens.settings
    app.dependency_overrides[server_now] = lambda: float(END)
    yield TestClient(app)
    app.dependency_overrides.clear()


def ask(client: TestClient, method: str, path: str, tank: int, headers: dict) -> int:
    """The status of an endpoint for this tank, its plant, its device or its alarm."""
    values, _, _ = CASES.get((method, path), ({}, 0, 0))
    ids = {"tank_id": tank, "plant_id": PLANT_OF[tank]}
    url = path.format(device_id=f"DEV-{tank}", event_id=1000 + tank, **ids)
    sent = {"params": values} if method == "get" else {"json": values}
    return client.request(method, url, headers=headers, **sent).status_code


def listed(client: TestClient, headers: dict) -> dict[int, list[int]]:
    response = client.get("/v1/plants", headers=headers)
    assert response.status_code == 200
    return {p["id"]: [tank["id"] for tank in p["tanks"]] for p in response.json()["plants"]}


def reading_times(client: TestClient, device: str, headers: dict) -> list[int]:
    params = SECONDS | {"signal": SIGNAL}
    response = client.get(f"/v1/devices/{device}/readings", params=params, headers=headers)
    assert response.status_code == 200
    return [point["t"] for point in response.json()["points"]]


def test_every_endpoint_has_a_case_here() -> None:
    """A new endpoint must be tried with a limited user: add it to ``CASES``."""
    paths = app.openapi()["paths"]
    found = {(m, path) for path, methods in paths.items() for m in methods if path != "/health"}
    assert found == set(CASES) | ELSEWHERE


def answers(client: TestClient, method: str, path: str, headers: dict) -> dict[int, int]:
    return {tank: ask(client, method, path, tank, headers) for tank in PLANT_OF}


@pytest.mark.parametrize(("method", "path"), CASES)
def test_an_endpoint_answers_inside_the_limit_and_not_outside(client, method: str, path) -> None:
    _, inside, outside = CASES[method, path]
    expected = dict.fromkeys(INSIDE, inside) | dict.fromkeys(OUTSIDE, outside)
    assert answers(client, method, path, user()) == expected


def test_a_maintenance_user_is_limited_in_the_same_way(client) -> None:
    for (method, path), (_, inside, outside) in CASES.items():
        expected = dict.fromkeys(INSIDE, inside) | dict.fromkeys(OUTSIDE, outside)
        assert answers(client, method, path, user(role="maintenance")) == expected, path


@pytest.mark.parametrize(
    ("method", "path"), [case for case, (_, inside, _) in CASES.items() if inside != 403]
)
def test_without_a_limit_the_whole_customer_answers(client, method: str, path: str) -> None:
    _, inside, outside = CASES[method, path]
    expected = dict.fromkeys(PLANT_OF, inside) | {41: outside}
    assert answers(client, method, path, user("all")) == expected


@pytest.mark.parametrize(
    ("limit", "plants"),
    [
        ("all", {1: [11, 12], 2: [21, 22], 3: [31]}),
        (LIMIT, {1: [11, 12], 2: [21]}),
        ("plants:3", {3: [31]}),
        ("tanks:22,31", {2: [22], 3: [31]}),
        pytest.param("plants:1 tanks:11", {1: [11, 12]}, id="a-tank-of-a-plant-in-the-limit"),
        pytest.param("plants:4 tanks:41", {}, id="another-customers"),
        pytest.param("plants:99 tanks:99", {}, id="unknown"),
        pytest.param("plants:1,99 tanks:41", {1: [11, 12]}, id="the-known-rest-still-works"),
    ],
)
def test_the_list_shows_what_the_limit_names(client, limit: str, plants: dict) -> None:
    assert listed(client, user(limit)) == plants
    opened = {tank for tanks in plants.values() for tank in tanks}
    path = "/v1/tanks/{tank_id}/alarm-thresholds"
    found = {t for t, status in answers(client, "get", path, user(limit)).items() if status == 200}
    assert found == opened


def test_a_plant_without_tanks_is_listed_only_inside_the_limit(client, engine) -> None:
    add(
        engine,
        PlantRow(id=5, customer_id=OURS, name="New"),
        PlantRow(id=6, customer_id=OURS, name="Old"),
    )
    assert listed(client, user("plants:5 tanks:11")) == {1: [11], 5: []}


def test_a_plants_own_limits_need_the_plant_and_not_only_a_tank_of_it(client) -> None:
    expected = dict.fromkeys(PLANT_OF, 403) | {11: 200, 12: 200}
    assert answers(client, "get", PLANT_LIMITS, user()) == expected


def test_a_moved_device_shows_only_its_time_inside_the_limit(client) -> None:
    assert reading_times(client, "DEV-M", user("all")) == SCAN_TIMES
    inside = [t for t in SCAN_TIMES if t < LEFT or t >= BACK]
    assert reading_times(client, "DEV-M", user()) == inside
    assert reading_times(client, "DEV-M", user("tanks:22")) == [
        t for t in SCAN_TIMES if LEFT <= t < BACK
    ]


def test_latest_needs_the_device_to_be_inside_the_limit_now(client) -> None:
    path = "/v1/devices/DEV-M/latest"
    assert client.get(path, headers=user("tanks:21")).json()["last_t"] == SCAN_TIMES[-1]
    assert client.get(path, headers=user("plants:1")).status_code == 404


def test_the_change_log_keeps_the_plants_changes_for_those_who_have_the_plant(
    client, engine
) -> None:
    change = {"at_unix_ms": T * 1000, "subject": "admin-1", "role": "admin", "kind": "limits"}
    after = {"after_row_id": 2, "after": "{}"}
    add(engine, ConfigChangeRow(plant_id=2, **change, **after))
    add(engine, ConfigChangeRow(tank_id=21, **change, **after))

    def plants_logged(headers: dict) -> list[int | None]:
        response = client.get("/v1/tanks/21/config-changes", params=MILLISECONDS, headers=headers)
        return [entry["plant_id"] for entry in response.json()["changes"]]

    assert plants_logged(user()) == [None]
    assert plants_logged(user("plants:2")) == [None, 2]
    assert plants_logged(user("all")) == plants_logged(staff()) == [None, 2]


def test_an_admin_with_a_limit_is_refused_everywhere(client) -> None:
    for method, path in [*CASES, *ELSEWHERE]:
        assert ask(client, method, path, 11, user(role="admin")) == 403
    assert listed(client, user("all", role="admin")) == {1: [11, 12], 2: [21, 22], 3: [31]}


def test_our_own_staff_stay_unlimited(client) -> None:
    assert listed(client, staff()) == {1: [11, 12], 2: [21, 22], 3: [31], 4: [41]}
    assert reading_times(client, "DEV-M", staff()) == SCAN_TIMES
