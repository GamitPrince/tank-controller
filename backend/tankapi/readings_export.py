"""A tank's stored readings over a chosen period, as a CSV file (S-220).

``GET /v1/tanks/{tank_id}/readings.csv?from=<t>&to=<t>&resolution=second|minute``, with ``t``
in Unix seconds, ``[from, to)``, and ``signal=<id>`` repeated to choose signals. Read-only.

One row per stored reading, ordered by time, device and signal. Values are written as stored,
the scaled integers or bools, with their quality; nothing is converted, filled in or left for
zero. Radar level rows (signal 1001) also carry the level % and volume computed on read, with
the calculation version (S-217). The ``resolution`` column and the file name say whether the
rows are readings or per-minute summaries. Only readings of a device's time on the tank are
written, so no other tank's or customer's readings get in.

The file is built on disk before it is sent, so that a slow reader holds no connection.
"""

import csv
import io
import tempfile
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import IO, Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import ColumnElement, and_, inspect, or_, select
from sqlalchemy.orm import Session

from tankapi.auth import Caller, require_caller
from tankapi.db import SampleRow
from tankapi.level import CALCULATION_VERSION, RADAR_LEVEL_SIGNAL_ID
from tankapi.level_history import (
    MAX_MINUTE_RANGE_S,
    Configs,
    Figures,
    Point,
    Resolution,
    Stretch,
    history_inputs,
    minute_point,
    minutes_within,
    second_point,
)
from tankapi.liveness import StaleRules, get_stale_rules, update_rate_ms
from tankapi.reading_minutes import MINUTES_TABLE, READING_MINUTES
from tankapi.readings import HTTP_UNPROCESSABLE, sampled_within
from tankapi.records import Quality
from tankapi.sample_time import to_unix_s
from tankapi.session import SessionDependency

MAX_SECOND_RANGE_S = 6 * 3600
MAX_RANGE_S = {Resolution.SECOND: MAX_SECOND_RANGE_S, Resolution.MINUTE: MAX_MINUTE_RANGE_S}
FETCH_ROWS = 5000
MEMORY_BYTES = 4 * 1024 * 1024
CHUNK_BYTES = 64 * 1024
# interfaces/signals-v1.yaml; a test checks this against the list.
SIGNAL_NAMES = {
    1001: "level_radar_loop_current",
    1002: "level_pressure_loop_current",
    2001: "temp_product_upper_a",
    2002: "temp_product_upper_b",
    2003: "temp_product_middle_a",
    2004: "temp_product_middle_b",
    2005: "temp_product_bottom_a",
    2006: "temp_product_bottom_b",
    3001: "level_switch_high_high",
    3002: "level_switch_low_low",
    3011: "alarm_level_pressure_low",
    3012: "alarm_level_pressure_high",
    3013: "alarm_level_radar_low",
    3014: "alarm_level_radar_high",
    3015: "alarm_temp_mixture_low",
    3016: "alarm_dry_run",
    3021: "status_inlet_valve",
    3022: "status_inlet_pump",
    3023: "status_outlet_pump",
    3024: "status_outlet_valve",
    3025: "status_mixture_motor",
    3026: "status_base_heater",
    3027: "status_main_heater",
    9001: "health_uptime",
    9002: "health_log_buffer_used",
    9003: "health_cloud_link_up",
    9004: "health_clock_sync_warning",
}
FIGURES = ("level_mm", "level_percent", "volume_l")
VERSIONS = ("table_version", "calculation_version")
SECOND_COLUMNS = (
    ("resolution", "time_utc", "device_id", "boot_id", "sequence", "signal_id", "signal_name")
    + ("signal_list_version", "quality", "age_ms", "value", "level_status")
    + FIGURES
    + VERSIONS
)
MINUTE_COLUMNS = (
    ("resolution", "time_utc", "device_id", "signal_id", "signal_name", "samples")
    + ("good_samples", "worst_quality", "min_value", "max_value", "avg_value", "true_samples")
    + ("level_status",)
    + FIGURES
    + tuple(f"{prefix}_{name}" for prefix in ("min", "max") for name in FIGURES)
    + VERSIONS
)

router = APIRouter()


@router.get("/tanks/{tank_id}/readings.csv", response_class=StreamingResponse)
def get_readings_csv(
    session: SessionDependency,
    caller: Annotated[Caller, Depends(require_caller)],
    rules: Annotated[StaleRules, Depends(get_stale_rules)],
    tank_id: Annotated[int, Path(ge=1)],
    start: Annotated[int, Query(alias="from", ge=0, description="Unix seconds, included.")],
    end: Annotated[int, Query(alias="to", ge=0, description="Unix seconds, excluded.")],
    resolution: Resolution,
    signals: Annotated[list[int] | None, Query(alias="signal", description="All if none.")] = None,
) -> StreamingResponse:
    """The tank's stored readings in ``[from, to)`` as a CSV file."""
    limit = MAX_RANGE_S[resolution]
    if not start < end <= start + limit:
        raise HTTPException(HTTP_UNPROCESSABLE, f"need from < to <= from + {limit}")
    stretches, configs = history_inputs(session, caller, tank_id, start, end)
    if resolution is Resolution.SECOND:
        stale_after_ms = rules.age_factor * update_rate_ms(RADAR_LEVEL_SIGNAL_ID)
        columns = SECOND_COLUMNS
        rows = _second_rows(session, stretches, signals, configs, stale_after_ms)
    else:
        columns = MINUTE_COLUMNS
        rows = _minute_rows(session, stretches, signals, configs)
    name = f"tank-{tank_id}-{resolution.value}-{start}-{end}.csv"
    return StreamingResponse(
        _chunks(_write(columns, rows)),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


def _write(columns: tuple[str, ...], rows: Iterator[dict]) -> IO[bytes]:
    # Not a with block: _chunks closes it once it is sent.
    file = tempfile.SpooledTemporaryFile(max_size=MEMORY_BYTES)  # noqa: SIM115
    text = io.TextIOWrapper(file, encoding="utf-8", newline="")
    writer = csv.DictWriter(text, columns)
    writer.writeheader()
    writer.writerows(rows)
    text.detach()  # flushes, and leaves the file open
    file.seek(0)
    return file


def _chunks(file: IO[bytes]) -> Iterator[bytes]:
    with file:
        while chunk := file.read(CHUNK_BYTES):
            yield chunk


def _utc(t: int) -> str:
    return f"{datetime.fromtimestamp(t, UTC):%Y-%m-%dT%H:%M:%SZ}"


def _second_rows(
    session: Session,
    stretches: list[Stretch],
    signals: list[int] | None,
    configs: Configs,
    stale_after_ms: float,
) -> Iterator[dict]:
    if not stretches:
        return
    inside = _on_tank(SampleRow.device_id, stretches, sampled_within)
    query = select(SampleRow).where(inside)
    if signals:
        query = query.where(SampleRow.signal_id.in_(signals))
    order = (SampleRow.t, SampleRow.device_id, SampleRow.signal_id)
    query = query.order_by(*order, SampleRow.sequence, SampleRow.boot_id, SampleRow.position)
    for row in session.scalars(query.execution_options(yield_per=FETCH_ROWS)):
        yield _second_row(row, configs, stale_after_ms)


def _second_row(row: SampleRow, configs: Configs, stale_after_ms: float) -> dict:
    reading = row.to_reading()
    value = reading.value
    line = {
        "resolution": Resolution.SECOND.value,
        "time_utc": _utc(to_unix_s(row.t)),
        "device_id": row.device_id,
        "boot_id": row.boot_id.hex(),
        "sequence": row.sequence,
        "signal_id": row.signal_id,
        "signal_name": SIGNAL_NAMES.get(row.signal_id),
        "signal_list_version": row.signal_list_version,
        "quality": reading.quality.name.lower(),
        "age_ms": reading.age_ms,
        "value": str(value).lower() if isinstance(value, bool) else value,
    }
    if row.signal_id == RADAR_LEVEL_SIGNAL_ID:
        line |= _level(second_point(row, configs, stale_after_ms))
    return line


def _minute_rows(
    session: Session, stretches: list[Stretch], signals: list[int] | None, configs: Configs
) -> Iterator[dict]:
    # SQLite has no continuous aggregate, so it has no minutes (S-135).
    if not stretches or not inspect(session.connection()).has_table(READING_MINUTES):
        return
    columns = MINUTES_TABLE.c
    inside = _on_tank(columns.device_id, stretches, minutes_within)
    query = select(MINUTES_TABLE).where(inside)
    if signals:
        query = query.where(columns.signal_id.in_(signals))
    query = query.order_by(columns.minute, columns.device_id, columns.signal_id)
    for row in session.execute(query.execution_options(yield_per=FETCH_ROWS)):
        line = dict(row._mapping)
        line["resolution"] = Resolution.MINUTE.value
        line["time_utc"] = _utc(to_unix_s(line.pop("minute")))
        line["signal_name"] = SIGNAL_NAMES.get(row.signal_id)
        line["worst_quality"] = Quality(row.worst_quality).name.lower()
        if row.signal_id == RADAR_LEVEL_SIGNAL_ID:
            line |= _level(minute_point(row, configs))
        yield line


def _on_tank(device_id: ColumnElement, stretches: list[Stretch], during) -> ColumnElement[bool]:
    return or_(*(and_(device_id == device, during(a, b)) for device, a, b in stretches))


def _level(point: Point) -> dict:
    """The level columns of a radar row; figures that do not exist stay empty."""
    line: dict = {"level_status": point.status.value, "table_version": point.table_version}
    if point.table_version is not None:
        line["calculation_version"] = CALCULATION_VERSION
    for prefix, figures in (("", point.value), ("min_", point.min), ("max_", point.max)):
        line |= _figures(prefix, figures)
    return {key: value for key, value in line.items() if value is not None}


def _figures(prefix: str, figures: Figures | None) -> dict:
    return {} if figures is None else {prefix + k: v for k, v in figures.model_dump().items()}
