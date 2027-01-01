"""Claims, moves and limits in the change log, and the device limit (S-209).

TEST DATA ONLY. Customer 10 has plant 100 with tanks 101 and 102, and plant 110 with tank 111.
Customer 20 has plant 200 with tank 201.
"""

import threading
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor

import pytest
from alembic import command
from conftest import POSTGRES, alembic_config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, event, func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from test_claim import add, client, person  # noqa: F401  (a fixture)

from tankapi.db import AssignmentRow, ConfigChangeRow, CustomerRow, PlantRow, TankRow
from tankapi.settings_edit import now_ms

pytestmark = pytest.mark.postgres

ADMIN = "user-1"
OPEN = AssignmentRow.valid_to_unix_s.is_(None)
TEN_MINUTES_MS = 600_000
FULL_TANK = {"detail": "the tank is full: device limit 1"}
FULL_PLANT = {"detail": "the plant is full: device limit 1"}
RACE_TIMEOUT_S = 20
# Long enough for a claim without a lock to overtake, on a slow machine too.
OVERTAKE_S = 1.0


@pytest.fixture
def site(engine: Engine) -> Engine:
    add_sites(engine)
    return engine


def add_sites(engine: Engine) -> None:
    add(engine, CustomerRow(id=10, name="TestCorp"), CustomerRow(id=20, name="OtherCorp"))
    plants = ((100, 10), (110, 10), (200, 20))
    add(engine, *(PlantRow(id=p, customer_id=c, name=f"Plant {p}") for p, c in plants))
    tanks = ((101, 100), (102, 100), (111, 110), (201, 200))
    add(engine, *(TankRow(id=t, plant_id=p, name=f"Tank {t}") for t, p in tanks))


def claim(client: TestClient, device: str, tank: int, customer: int = 10):  # noqa: F811
    headers = person(customer_id=customer)
    return client.post(f"/v1/devices/{device}/claim", headers=headers, json={"tank_id": tank})


def limit(client: TestClient, place: str, devices: int, records: int = 90_000):  # noqa: F811
    body = {"max_devices": devices, "max_records_per_day": records}
    return client.post(f"/v1/{place}/limits", headers=person(), json=body)


def history(client: TestClient, tank: int, customer: int = 10) -> list[dict]:  # noqa: F811
    """The tank's changes as its customer's operator reads them, oldest first."""
    window = {"from": now_ms() - TEN_MINUTES_MS, "to": now_ms() + TEN_MINUTES_MS}
    headers = person("operator", customer)
    response = client.get(f"/v1/tanks/{tank}/config-changes", params=window, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["changes"][::-1]


def stored(engine: Engine) -> int:
    with Session(engine) as db:
        return db.scalar(select(func.count(ConfigChangeRow.id)))


def devices_on(engine: Engine, *tanks: int) -> int:
    query = select(func.count(AssignmentRow.id)).where(OPEN, AssignmentRow.tank_id.in_(tanks))
    with Session(engine) as db:
        return db.scalar(query)


def test_a_claim_and_a_move_are_recorded_once_each(site, client) -> None:  # noqa: F811
    start = now_ms()
    for tank in (101, 101, 102, 102):
        assert claim(client, "DEV-A", tank).status_code == 200

    claimed, moved = history(client, 101)
    assert stored(site) == 2
    assert history(client, 102) == [moved]
    for change in (claimed, moved):
        assert (change["subject"], change["role"]) == (ADMIN, "admin")
        assert (change["kind"], change["plant_id"]) == ("device_assignment", None)
        assert start <= change["at"] <= now_ms()
    assert (claimed["before"], claimed["before_row_id"]) == (None, None)
    assert claimed["after"] == moved["before"] == {"device_id": "DEV-A", "tank_id": 101}
    assert claimed["after_row_id"] == moved["before_row_id"]
    assert moved["after"] == {"device_id": "DEV-A", "tank_id": 102}


def test_a_refused_claim_is_not_recorded(site, client) -> None:  # noqa: F811
    assert claim(client, "DEV-A", 201, customer=20).status_code == 200
    assert claim(client, "DEV-A", 101).status_code == 403
    assert claim(client, "DEV-A", 9999).status_code == 404
    assert stored(site) == 1


def test_a_device_that_changed_customers_shows_neither_the_other(site, client) -> None:  # noqa: F811
    assert claim(client, "DEV-A", 201, customer=20).status_code == 200
    with site.begin() as db:  # Given up by hand; no endpoint does it (S-203).
        db.execute(text("UPDATE device_assignments SET valid_to_unix_s = valid_from_unix_s + 1"))
        db.execute(text("UPDATE device_assignments SET valid_from_unix_s = valid_from_unix_s - 9"))
        db.execute(text("UPDATE device_assignments SET valid_to_unix_s = valid_from_unix_s + 1"))
    assert claim(client, "DEV-A", 101).status_code == 200

    [theirs], [ours] = history(client, 201, customer=20), history(client, 101)
    assert (theirs["before"], theirs["after"]["tank_id"]) == (None, 201)
    assert (ours["before"], ours["after"]["tank_id"]) == (None, 101)
    other = client.get("/v1/tanks/201/config-changes?from=0&to=1", headers=person())
    assert other.status_code == 404


@pytest.mark.parametrize("place, plant", [("plants/100", 100), ("tanks/101", None)])
def test_a_change_of_limits_is_recorded(site, client, place, plant) -> None:  # noqa: F811
    row_id = int(place.split("/")[1])
    for devices in (5, 5, 6):
        assert limit(client, place, devices).status_code == 200

    first, second = history(client, 101)
    assert stored(site) == 2
    assert {c["kind"] for c in (first, second)} == {"limits"}
    assert (first["subject"], first["role"], first["plant_id"]) == (ADMIN, "admin", plant)
    assert (first["before"], first["before_row_id"]) == (None, None)
    assert first["after"] == second["before"] == {"max_devices": 5, "max_records_per_day": 90_000}
    assert first["after_row_id"] == second["before_row_id"] == row_id
    assert second["after"]["max_devices"] == 6
    # A plant's limits concern its other tank too, a tank's only itself. No other plant's.
    assert history(client, 102) == ([first, second] if plant else [])
    assert history(client, 111) == history(client, 201, customer=20) == []


def test_without_the_record_nothing_changes(site, client) -> None:  # noqa: F811
    with site.begin() as db:
        db.execute(text("DROP TABLE config_changes"))
    for change in (
        lambda: claim(client, "DEV-A", 101),
        lambda: limit(client, "plants/100", 5),
        lambda: limit(client, "tanks/101", 5),
    ):
        with pytest.raises(DBAPIError, match="config_changes"):
            change()
    assert devices_on(site, 101) == 0
    with Session(site) as db:
        assert db.get(PlantRow, 100).limits is db.get(TankRow, 101).limits is None


@pytest.mark.parametrize(
    "place, refused, allowed, answer",
    [("tanks/101", 101, 102, FULL_TANK), ("plants/100", 102, 111, FULL_PLANT)],
)
def test_a_full_place_takes_no_more(site, client, place, refused, allowed, answer) -> None:  # noqa: F811
    assert limit(client, place, 1).status_code == 200
    assert claim(client, "DEV-A", 101).status_code == 200
    before = stored(site)

    response = claim(client, "DEV-B", refused)
    assert (response.status_code, response.json()) == (409, answer)
    assert stored(site) == before

    assert claim(client, "DEV-B", allowed).status_code == 200
    # Coming from elsewhere counts like a new device; the same claim again is no new one.
    assert claim(client, "DEV-B", refused).json() == answer
    assert claim(client, "DEV-A", 101).status_code == 200


def test_a_lower_limit_leaves_the_devices_and_their_moves(site, client) -> None:  # noqa: F811
    for device in ("DEV-A", "DEV-B"):
        assert claim(client, device, 101).status_code == 200
    assert limit(client, "plants/100", 1).status_code == 200

    assert devices_on(site, 101) == 2
    assert claim(client, "DEV-C", 102).json() == FULL_PLANT
    assert claim(client, "DEV-A", 102).status_code == 200
    # A device that left makes room, but the plant still has more than it may.
    assert claim(client, "DEV-A", 111).status_code == 200
    assert claim(client, "DEV-A", 102).json() == FULL_PLANT


@pytest.fixture
def first_waits(site: Engine) -> Iterator[None]:
    """Holds the first request that writes for a moment, just before its commit."""
    if site.dialect.name != POSTGRES:
        pytest.skip("SQLite has no row locks")
    person()  # Makes the cached signing key now: two threads would each make their own.
    turn = threading.Lock()

    def wait(_: Session) -> None:
        if turn.acquire(blocking=False):
            threading.Event().wait(OVERTAKE_S)

    event.listen(Session, "before_commit", wait)
    yield
    event.remove(Session, "before_commit", wait)


@pytest.mark.parametrize("place, tanks", [("tanks/101", (101, 101)), ("plants/100", (101, 102))])
def test_two_claims_do_not_pass_the_limit_together(site, client, first_waits, place, tanks) -> None:  # noqa: F811
    with site.begin() as db:
        table, row_id = place.split("/")
        row = '{"max_devices": 1, "max_records_per_day": 1}'
        db.execute(text(f"UPDATE {table} SET limits = :r WHERE id = {row_id}"), {"r": row})
    with client, ThreadPoolExecutor(2) as pool:
        claims = list(pool.map(lambda c: claim(client, *c), zip(("A", "B"), tanks, strict=True)))

    assert sorted(r.status_code for r in claims) == [200, 409]
    assert devices_on(site, 101, 102) == 1


def test_two_changes_of_limits_record_one_after_the_other(site, client, first_waits) -> None:  # noqa: F811
    with client, ThreadPoolExecutor(2) as pool:
        answers = list(pool.map(lambda n: limit(client, "plants/100", n), (3, 4)))

    assert [r.status_code for r in answers] == [200, 200]
    first, second = history(client, 101)
    assert (first["before"], second["before"]) == (None, first["after"])


OLD_ROW = (
    "INSERT INTO config_changes (at_unix_ms, subject, role, tank_id, kind, after_row_id, after)"
    " VALUES (5, 'admin-1', 'admin', 101, :kind, 1, '{}')"
)
ROWS = (
    "SELECT id, at_unix_ms, subject, role, tank_id, kind, after_row_id, after FROM config_changes"
)


def test_the_migration_keeps_the_log_and_never_shortens_it(database_url: str) -> None:
    config = alembic_config(database_url)
    command.upgrade(config, "0018")
    engine = create_engine(database_url)
    add_sites(engine)
    try:
        with engine.begin() as db:
            db.execute(text(OLD_ROW), {"kind": "alarm_threshold"})
            before = db.execute(text(ROWS)).all()
        for revision in ("0019", "0018", "0019"):
            (command.upgrade if revision == "0019" else command.downgrade)(config, revision)
            with engine.connect() as db:
                assert db.execute(text(ROWS)).all() == before
            for change in ("UPDATE config_changes SET subject = 'x'", "DELETE FROM config_changes"):
                with pytest.raises(DBAPIError, match="append-only"), engine.begin() as db:
                    db.execute(text(change))

        with engine.begin() as db:
            db.execute(text(OLD_ROW), {"kind": "device_assignment"})
        with pytest.raises(RuntimeError, match="nothing changed: 1 rows"):
            command.downgrade(config, "0018")
        assert stored(engine) == 2
    finally:
        engine.dispose()
