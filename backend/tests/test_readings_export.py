"""The CSV export (S-220). TEST DATA ONLY: every row here is made up.

The site and the helpers are test_level_history's: Example Co (7) has tank 71 with DEV-A,
Sample Co (8) is another customer. T is 2026-11-28 10:00:00 UTC.
"""

from pathlib import Path

import yaml
from fastapi.testclient import TestClient
from sqlalchemy import Engine, update
from sqlalchemy.orm import Session
from test_alarm_thresholds import add
from test_level_history import START, config, minutes, sample
from test_reading_minutes import DEVICE_A, EXAMPLE, SAMPLE, STAFF, T, client, customer, site
from test_reading_samples import ON_TIMESCALE, refresh_minutes

from tankapi.db import AssignmentRow, SampleRow
from tankapi.readings_export import (
    MAX_MINUTE_RANGE_S,
    MAX_SECOND_RANGE_S,
    SIGNAL_NAMES,
)
from tankapi.records import Quality

__all__ = ["client", "site"]  # fixtures

SIGNALS = Path(__file__).resolve().parents[2] / "interfaces" / "signals-v1.yaml"
BOOT = b"boot0001".hex()


def export(client: TestClient, resolution="second", seconds=3600, headers=STAFF, **more):
    params = {"from": START, "to": START + seconds, "resolution": resolution} | more
    return client.get("/v1/tanks/71/readings.csv", headers=headers, params=params)


def other(engine: Engine, signal: int, value: int | bool) -> None:
    is_bool = isinstance(value, bool)
    row = SampleRow(
        device_id=DEVICE_A,
        signal_id=signal,
        t=T,
        sequence=10_000,
        boot_id=b"boot0001",
        position=signal,
        signal_list_version=1,
        quality=Quality.GOOD,
        age_ms=5,
        value_int=None if is_bool else value,
        value_bool=value if is_bool else None,
    )
    add(engine, row)


def test_the_file_matches_the_stored_series_byte_for_byte(client: TestClient, site: Engine) -> None:
    config(site)
    sample(site, 0, 12_000)
    sample(site, 1, None, Quality.FAULT)
    sample(site, 3, 8_000)  # second 2 is a gap
    other(site, 3001, False)
    other(site, 2001, 15_025)
    response = export(client, headers=customer(EXAMPLE))
    assert response.headers["content-type"] == "text/csv; charset=utf-8"
    name = f"tank-71-second-{START}-{START + 3600}.csv"
    assert response.headers["content-disposition"] == f'attachment; filename="{name}"'
    first = f"second,2026-11-28T10:00:00Z,DEV-A,{BOOT},10000"
    expected = (
        "resolution,time_utc,device_id,boot_id,sequence,signal_id,signal_name,"
        "signal_list_version,quality,age_ms,value,level_status,level_mm,level_percent,"
        "volume_l,table_version,calculation_version\r\n"
        f"{first},1001,level_radar_loop_current,1,good,0,12000,ok,1000.0,50.0,1000.0,1,1\r\n"
        f"{first},2001,temp_product_upper_a,1,good,5,15025,,,,,,\r\n"
        f"{first},3001,level_switch_high_high,1,good,5,false,,,,,,\r\n"
        f"second,2026-11-28T10:00:01Z,DEV-A,{BOOT},10001,1001,level_radar_loop_current,"
        "1,fault,0,,fault,,,,1,1\r\n"
        f"second,2026-11-28T10:00:03Z,DEV-A,{BOOT},10003,1001,level_radar_loop_current,"
        "1,good,0,8000,ok,500.0,25.0,500.0,1,1\r\n"
    )
    assert response.content == expected.encode()


def test_chosen_signals_and_only_the_time_on_this_tank(client: TestClient, site: Engine) -> None:
    with Session(site) as session, session.begin():
        session.execute(
            update(AssignmentRow)
            .where(AssignmentRow.device_id == DEVICE_A)
            .values(valid_from_unix_s=START + 30, valid_to_unix_s=START + 60)
        )
    for second in (29, 30, 60):
        sample(site, second, 12_000)
    other(site, 2001, 1)
    other(site, 3001, True)
    lines = export(client, signal=[1001, 3001]).text.splitlines()[1:]
    assert [line.split(",")[1] for line in lines] == ["2026-11-28T10:00:30Z"]
    assert lines[0].endswith(",12000,unconfigured,,,,,")


def test_minutes_carry_stored_statistics_and_level(client: TestClient, site: Engine) -> None:
    config(site)
    minutes(site, (0, 60, 0, 8_000, 16_000, 12_000.0), (2, 0, 3, None, None, None))
    body = export(client, "minute", signal=1001).content
    head = "minute,2026-11-28T10:0"
    tail = ",DEV-A,1001,level_radar_loop_current,60,"
    assert body.split(b"\r\n")[1:] == [
        f"{head}0:00Z{tail}60,good,8000,16000,12000.0,0,ok,1000.0,50.0,1000.0,"
        "500.0,25.0,500.0,1500.0,75.0,1500.0,1,1".encode(),
        f"{head}2:00Z{tail}0,fault,,,,0,fault,,,,,,,,,,1,1".encode(),
        b"",
    ]


def test_an_old_period_has_no_seconds_and_says_so(client: TestClient, site: Engine) -> None:
    response = export(client)
    assert response.content.count(b"\r\n") == 1
    assert "-second-" in response.headers["content-disposition"]


def test_period_limits_and_other_customers(client: TestClient, site: Engine) -> None:
    assert export(client, seconds=MAX_SECOND_RANGE_S).status_code == 200
    assert export(client, seconds=MAX_SECOND_RANGE_S + 1).status_code == 422
    assert export(client, "minute", seconds=MAX_MINUTE_RANGE_S).status_code == 200
    assert export(client, "minute", seconds=MAX_MINUTE_RANGE_S + 1).status_code == 422
    assert export(client, seconds=0).status_code == 422
    assert export(client, headers=customer(SAMPLE)).status_code == 404
    assert client.get("/v1/tanks/71/readings.csv").status_code == 401


def test_the_signal_names_are_the_signal_lists() -> None:
    groups = yaml.safe_load(SIGNALS.read_text(encoding="utf-8")).values()
    listed = {s["id"]: s["name"] for g in groups if isinstance(g, list) for s in g}
    assert listed == SIGNAL_NAMES


@ON_TIMESCALE
def test_the_real_minute_aggregate_is_exported(client: TestClient, site: Engine) -> None:
    sample(site, 0, 12_000)
    sample(site, 1, 13_000)
    refresh_minutes(site)
    line = export(client, "minute").text.splitlines()[1]
    assert ",2,2,good,12000,13000,12500.0,0,unconfigured," in line
