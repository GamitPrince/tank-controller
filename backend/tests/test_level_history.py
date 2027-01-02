"""A tank's level over a period (S-217). TEST DATA ONLY: every row here is made up.

The site is test_reading_minutes': Example Co (7) has tank 71 with DEV-A. SQLite has a
plain table in place of the continuous aggregate.
"""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text, update
from sqlalchemy.orm import Session
from test_alarm_thresholds import add
from test_level_config import chained
from test_reading_minutes import (
    DEVICE_A,
    EXAMPLE,
    SAMPLE,
    SQLITE_MINUTES,
    STAFF,
    T,
    client,
    customer,
    site,
)
from test_reading_samples import ON_TIMESCALE, refresh_minutes

from tankapi.db import AssignmentRow, LevelConfigRow, SampleRow
from tankapi.level_history import MAX_MINUTE_POINTS
from tankapi.records import Quality

__all__ = ["client", "site"]  # fixtures

START = int(T.timestamp())
INSERT = text(
    "INSERT INTO reading_minutes VALUES (:device, :minute, 1001, 60, :good, :worst,"
    " :low, :high, :avg, 0)"
)


def config(engine: Engine, version: int = 1, valid_from: int = 0, until: int | None = None) -> None:
    """0 to 2000 mm on 4 to 20 mA, 1 litre per mm."""
    row = LevelConfigRow(
        id=version,
        tank_id=71,
        version=version,
        calculation_version=1,
        valid_from_unix_s=valid_from,
        valid_to_unix_s=until,
        range_low_mm=0,
        range_high_mm=2000,
        max_height_mm=2000,
    )
    add(engine, row)
    add(engine, *chained(version, ((0, 0), (2000, 2000))))


def sample(engine: Engine, second: int, value: int | None, quality=Quality.GOOD, age_ms=0) -> None:
    row = SampleRow(
        device_id=DEVICE_A,
        signal_id=1001,
        t=T + timedelta(seconds=second),
        sequence=second + 10_000,
        boot_id=b"boot0001",
        position=0,
        signal_list_version=1,
        quality=quality,
        age_ms=age_ms,
        value_int=value,
    )
    add(engine, row)


def minutes(engine: Engine, *rows: tuple) -> None:
    with Session(engine) as session, session.begin():
        session.execute(text(SQLITE_MINUTES))
        for number, good, worst, low, high, avg in rows:
            at = f"{T + timedelta(minutes=number):%Y-%m-%d %H:%M:%S.000000}"
            values = {"device": DEVICE_A, "minute": at}
            values |= {"good": good, "worst": worst, "low": low, "high": high, "avg": avg}
            session.execute(INSERT, values)


def history(client: TestClient, resolution="second", start=START, end=START + 3600, headers=STAFF):
    params = {"from": start, "to": end, "resolution": resolution}
    return client.get("/v1/tanks/71/level/history", headers=headers, params=params)


def test_seconds_give_figures_only_for_good_readings(client: TestClient, site: Engine) -> None:
    config(site)
    sample(site, 0, 12_000)
    sample(site, 1, None, Quality.FAULT)
    sample(site, 2, 12_000, age_ms=10**9)
    body = history(client, headers=customer(EXAMPLE)).json()
    assert body["resolution"] == "second" and body["calculation_version"] == 1
    assert [p["status"] for p in body["points"]] == ["ok", "fault", "stale"]
    assert body["points"][0]["value"] == {"level_mm": 1000, "level_percent": 50, "volume_l": 1000}
    assert [p["value"] for p in body["points"][1:]] == [None, None]


def test_each_reading_uses_the_configuration_of_its_time(client: TestClient, site: Engine) -> None:
    config(site, version=1, valid_from=START, until=START + 10)
    config(site, version=2, valid_from=START + 10)
    for second in (-1, 9, 10):
        sample(site, second, 12_000)
    points = history(client, start=START - 5, end=START + 60).json()["points"]
    assert [p["table_version"] for p in points] == [None, 1, 2]
    assert points[0]["status"] == "unconfigured"


def test_only_the_devices_time_on_this_tank_counts(client: TestClient, site: Engine) -> None:
    config(site)
    with Session(site) as session, session.begin():
        session.execute(
            update(AssignmentRow)
            .where(AssignmentRow.device_id == DEVICE_A)
            .values(valid_from_unix_s=START + 30, valid_to_unix_s=START + 150)
        )
    sample(site, 29, 12_000)
    sample(site, 30, 12_000)
    sample(site, 150, 12_000)
    assert [p["t"] for p in history(client).json()["points"]] == [START + 30]
    minutes(site, *[(n, 60, 0, 8_000, 8_000, 8_000.0) for n in range(3)])
    # Minute 0 began before the claim and minute 2 ran past the release.
    assert [p["t"] for p in history(client, "minute").json()["points"]] == [START + 60]


def test_minutes_give_average_min_and_max_and_leave_gaps(client: TestClient, site: Engine) -> None:
    config(site)
    minutes(
        site,
        (0, 59, 2, 8_000, 16_000, 12_000.4),
        (2, 0, 3, None, None, None),
        (3, 60, 0, 3_000, 12_000, 11_000.0),
    )
    points = history(client, "minute").json()["points"]
    assert [p["t"] for p in points] == [START, START + 120, START + 180]
    assert [p["status"] for p in points] == ["ok", "fault", "out_of_range"]
    first = points[0]
    assert [first[k]["level_mm"] for k in ("value", "min", "max")] == [1000, 500, 1500]
    assert (first["good_samples"], first["samples"]) == (59, 60)
    assert points[2]["value"] is None


def test_minutes_are_paged_between_two_minutes(client: TestClient, site: Engine) -> None:
    minutes(site, *[(n, 60, 0, 8_000, 8_000, 8_000.0) for n in range(MAX_MINUTE_POINTS + 1)])
    end = START + (MAX_MINUTE_POINTS + 5) * 60
    body = history(client, "minute", end=end).json()
    assert len(body["points"]) == MAX_MINUTE_POINTS
    rest = history(client, "minute", start=body["next_from"], end=end).json()
    assert len(rest["points"]) == 1 and rest["next_from"] is None


def test_no_aggregate_means_no_minutes(client: TestClient) -> None:
    assert history(client, "minute").json()["points"] == []


@pytest.mark.parametrize(
    ("resolution", "seconds"), [("second", 3601), ("minute", 31 * 86_400 + 1), ("second", 0)]
)
def test_a_period_out_of_limits_is_refused(client: TestClient, resolution, seconds) -> None:
    assert history(client, resolution, end=START + seconds).status_code == 422


def test_another_customers_tank_is_not_found(client: TestClient) -> None:
    assert history(client, headers=customer(SAMPLE)).status_code == 404


def test_overlapping_configurations_are_refused(client: TestClient, site: Engine) -> None:
    config(site, version=1, until=START + 10)
    config(site, version=2, valid_from=START)
    assert history(client).status_code == 500


@ON_TIMESCALE
def test_the_real_aggregate_gives_minute_figures(client: TestClient, site: Engine) -> None:
    config(site)
    for second, ua in enumerate((8_000, 16_000)):
        sample(site, second, ua)
    refresh_minutes(site)
    (point,) = history(client, "minute").json()["points"]
    assert point["value"]["level_mm"] == 1000
    assert (point["min"]["level_mm"], point["max"]["level_mm"]) == (500, 1500)
