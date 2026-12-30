"""``/readings``, ``/latest``, the minutes and the alarms from one table (S-183).

The fixed answers below were taken from the code before S-183, so they show that nothing
but the order within one second changed. TEST DATA ONLY: every name and value is made up.
DEV-A is on tank 1 of customer 1 from T and on tank 2 of customer 2 from MOVED.
"""

from collections.abc import Callable, Iterator

import access_tokens
import cbor2
import pytest
from conftest import has_timescale
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, event, select
from sqlalchemy.orm import Session
from test_alarm_thresholds import add, threshold
from test_reading_samples import refresh_minutes

from tankapi import auth, liveness, session
from tankapi.db import (
    AlarmEventRow,
    AssignmentRow,
    CustomerRow,
    DeviceRow,
    PlantRow,
    ReadingRow,
    ScanRow,
    TankRow,
)
from tankapi.ingest import Accepted, ingest_message
from tankapi.main import app

pytestmark = pytest.mark.postgres

T = 1_763_683_200
MOVED = T + 60
NOW = MOVED + 1
RADAR, SWITCH = 1001, 3001
BOOT, EARLIER_BOOT = bytes([1] * 16), bytes([2] * 16)
SERVICE = {auth.GROUPS_CLAIM: ["service"]}
FIRST, SECOND = (
    {auth.GROUPS_CLAIM: ["operator"], auth.CUSTOMER_CLAIM: customer} for customer in ("1", "2")
)
NOT_FOUND = 404


def scan(
    seq: int, t: int | None, radar: int | None, contact: bool | None = None, boot: bytes = BOOT
) -> dict:
    """One scan; a radar value of None is a fault, and a contact of None is not sent."""
    level = {"id": RADAR, "age": 20} | ({"q": 3} if radar is None else {"q": 0, "val": radar})
    contacts = [] if contact is None else [{"id": SWITCH, "q": 0, "age": 30, "val": contact}]
    timed = {"tk": False} if t is None else {"tk": True, "t": t}
    header = {"v": 1, "dev": "DEV-A", "sl": 1, "boot": boot, "seq": seq, "up": seq * 1000}
    return header | timed | {"r": [level, *contacts]}


def gap(seq: int, first_t: int, last_t: int) -> dict:
    first, last = (
        {"boot": BOOT, "seq": seq + n, "up": 0, "tk": True, "t": t}
        for n, t in enumerate((first_t, last_t))
    )
    return {"v": 1, "dev": "DEV-A", "gap": {"lost": 2, "first": first, "last": last}}


START = [scan(0, None, 1), scan(1, T, 17_000, True), scan(2, T + 1, 18_100), scan(3, T + 2, None)]
MESSAGES = [
    START,
    START,  # delivered twice
    [gap(4, T + 3, T + 4), scan(6, T + 5, 17_000)],
    [scan(90, T + 3, 19_000, boot=EARLIER_BOOT)],  # late
    [scan(61, MOVED, 18_500)],
    [scan(62, None, 5)],
]
# t, sequence, quality, age_ms, value
BEFORE_THE_MOVE = [
    (T, 1, "good", 20, 17_000),
    (T + 1, 2, "good", 20, 18_100),
    (T + 2, 3, "fault", 20, None),
    (T + 3, 90, "good", 20, 19_000),
    (T + 5, 6, "good", 20, 17_000),
]
AFTER_THE_MOVE = [(MOVED, 61, "good", 20, 18_500)]


def ingest(engine: Engine, *messages: list[dict]) -> None:
    for message in messages:
        with Session(engine) as db:
            sent = ingest_message(
                db, "tank/DEV-A/records", cbor2.dumps(message), clock=lambda: float(NOW)
            )
            assert isinstance(sent, Accepted)


def remove_the_old_copy(engine: Engine) -> None:
    """Every reading that ``reading_samples`` holds as well."""
    timed = select(ScanRow.id).where(ScanRow.time_known)
    with Session(engine) as db:
        db.execute(
            delete(ReadingRow)
            .where(ReadingRow.scan_record_id.in_(timed))
            .execution_options(synchronize_session=False)
        )
        db.commit()


@pytest.fixture
def site(engine: Engine) -> Engine:
    add(engine, *(CustomerRow(id=n, name=f"Customer {n}") for n in (1, 2)))
    add(engine, *(PlantRow(id=n, customer_id=n, name="Plant A") for n in (1, 2)))
    add(engine, *(TankRow(id=n, plant_id=n, name="Tank 1") for n in (1, 2)))
    add(engine, DeviceRow(device_id="DEV-A"), threshold(1, T), threshold(2, T, tank_id=2))
    first = AssignmentRow(device_id="DEV-A", tank_id=1, valid_from_unix_s=T, valid_to_unix_s=MOVED)
    add(engine, first, AssignmentRow(device_id="DEV-A", tank_id=2, valid_from_unix_s=MOVED))
    return engine


Ask = Callable[..., dict]


@pytest.fixture
def ask(site: Engine) -> Iterator[Ask]:
    app.dependency_overrides[session.get_engine] = lambda: site
    app.dependency_overrides[auth.get_settings] = access_tokens.settings
    app.dependency_overrides[liveness.server_now] = lambda: float(NOW)
    app.dependency_overrides[liveness.get_stale_rules] = liveness.StaleRules
    client = TestClient(app)

    def answer(path: str, claims: dict = SERVICE, status: int = 200, **params: object) -> dict:
        response = client.get(f"/v1/{path}", params=params, headers=access_tokens.bearer(**claims))
        assert response.status_code == status, response.text
        return response.json()

    yield answer
    app.dependency_overrides.clear()


def points(ask: Ask, claims: dict = SERVICE, signal: int = RADAR) -> list[tuple]:
    params = {"signal": signal, "from": T - 100, "to": T + 100}
    found = ask("devices/DEV-A/readings", claims, **params)["points"]
    return [(p["t"], p["sequence"], p["quality"], p["age_ms"], p["value"]) for p in found]


def newest(ask: Ask, claims: dict = SERVICE) -> dict:
    values = ask("devices/DEV-A/latest", claims)["values"]
    return {
        v["signal_id"]: (v["t"], v["sequence"], v["quality"], v["value"], v["liveness"])
        for v in values
    }


@pytest.mark.parametrize("old_copy", ["kept", "removed"])
def test_the_answers_are_the_same_as_before(site: Engine, ask: Ask, old_copy: str) -> None:
    ingest(site, *MESSAGES)
    if old_copy == "removed":
        remove_the_old_copy(site)

    assert points(ask) == BEFORE_THE_MOVE + AFTER_THE_MOVE
    assert points(ask, FIRST) == BEFORE_THE_MOVE
    assert points(ask, SECOND) == AFTER_THE_MOVE
    [contact] = points(ask, signal=SWITCH)
    assert contact == (T, 1, "good", 30, True)
    assert contact[-1] is True

    whole = ask("devices/DEV-A/readings", **{"signal": RADAR, "from": T + 3, "to": T + 4})
    assert whole["points"] == [
        {
            "t": T + 3,
            "boot_id": EARLIER_BOOT.hex(),
            "sequence": 90,
            "signal_list_version": 1,
            "quality": "good",
            "age_ms": 20,
            "value": 19_000,
        }
    ]
    assert [(g["lost"], g["first"]["t"], g["last"]["t"]) for g in whole["gaps"]] == [
        (2, T + 3, T + 4)
    ]
    assert whole["untimed"] == {"points": 2, "gaps": 0}

    radar = (MOVED, 61, "good", 18_500, "live")
    assert newest(ask) == {RADAR: radar, SWITCH: (T, 1, "good", True, "stale")}
    assert newest(ask, SECOND) == {RADAR: radar}
    ask("devices/DEV-A/latest", FIRST, NOT_FOUND)
    state = ask("devices/DEV-A/latest")
    assert (state["device"], state["last_t"]) == ("time-unknown", MOVED)


def test_the_alarm_events_are_the_same_as_before(site: Engine) -> None:
    ingest(site, *MESSAGES)

    columns = ("threshold_id", "state", "reason", "unix_time_s", "value", "quality")
    with Session(site) as db:
        rows = db.scalars(select(AlarmEventRow).order_by(AlarmEventRow.id)).all()
        events = [tuple(getattr(row, name) for name in columns) for row in rows]
        judged = [db.get(ScanRow, row.scan_record_id).sequence for row in rows]
    # The late scan at T + 3 is not judged, though its 19 mA is over the limit.
    assert events == [
        (1, "high", None, T + 1, 18_100.0, 0),
        (1, "cannot_evaluate", "fault", T + 2, None, 3),
        (1, "normal", None, T + 5, 17_000.0, 0),
        (2, "high", None, MOVED, 18_500.0, 0),
        (2, "cannot_evaluate", "time_unknown", None, None, 0),
    ]
    assert judged == [2, 3, 6, 61, 62]


def test_the_minutes_are_the_same_as_before(site: Engine, ask: Ask) -> None:
    if site.dialect.name != "postgresql" or not has_timescale(site):
        pytest.skip("only TimescaleDB makes minutes")
    ingest(site, *MESSAGES)
    remove_the_old_copy(site)
    refresh_minutes(site)

    window = {"start_time": "2025-11-21T00:00:00Z", "end_time": "2025-11-21T00:01:00Z"}
    minutes = ask("tanks/1/readings/minutes", FIRST, **window)["minutes"]
    names = ("signal_id", "samples", "good_samples", "min_value", "max_value", "true_samples")
    assert [tuple(m[name] for name in names) for m in minutes] == [
        (RADAR, 5, 4, 17_000, 19_000, 0),
        (SWITCH, 1, 1, None, None, 1),
    ]


@pytest.mark.parametrize("sequences", [(7, 8), (8, 7)], ids=["in-order", "late"])
def test_scans_of_one_second_are_ordered_by_sequence(
    site: Engine, ask: Ask, sequences: tuple[int, int]
) -> None:
    ingest(site, *([scan(seq, MOVED, 1000 * seq)] for seq in sequences))

    assert [(p[1], p[4]) for p in points(ask)] == [(7, 7000), (8, 8000)]
    assert newest(ask)[RADAR][1] == 8


def test_a_signal_sent_twice_in_one_scan_keeps_its_order(site: Engine, ask: Ask) -> None:
    twice = scan(1, MOVED, 9_000)
    twice["r"].append({"id": RADAR, "q": 0, "age": 20, "val": 4_000})
    ingest(site, [twice])

    assert [p[4] for p in points(ask)] == [9_000, 4_000]
    assert newest(ask)[RADAR][3] == 9_000


def test_no_alarm_reads_the_old_copy(site: Engine) -> None:
    statements: list[str] = []

    @event.listens_for(site, "before_cursor_execute")
    def note(_connection, _cursor, statement, *_rest) -> None:
        statements.append(statement)

    ingest(site, *MESSAGES)
    assert [s for s in statements if "FROM readings" in s or "JOIN readings" in s] == []


def test_a_range_past_the_last_possible_date_is_empty(site: Engine, ask: Ask) -> None:
    ingest(site, *MESSAGES)
    far = 10**15
    params = {"signal": RADAR, "from": far, "to": far + 60}
    assert ask("devices/DEV-A/readings", **params)["points"] == []
