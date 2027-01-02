"""A tank's level % and volume over a chosen period, computed on read (S-217).

``GET /v1/tanks/{tank_id}/level/history?from=<t>&to=<t>&resolution=second|minute``, with
``t`` in Unix seconds, ``[from, to)``, oldest first. Read-only, and nothing computed is stored.

The caller chooses the resolution and the answer names it. ``second`` uses the stored
readings, kept 90 days; ``minute`` uses ``reading_minutes`` (S-100), whose average, minimum
and maximum cover good samples only. A time with nothing stored has no point: nothing is
filled in. Each figure uses the level configuration in force at its point's time (S-086),
for a minute at the minute's start.

Only readings of a device's time on this tank are used, and a minute only if the device
was on the tank for all of it, so no other tank's or customer's readings get in.
"""

import logging
from enum import Enum
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, Field
from sqlalchemy import ColumnElement, Row, and_, inspect, select
from sqlalchemy.orm import Session

from tankapi.alarm_history import tank_visible
from tankapi.auth import Caller, require_caller
from tankapi.db import AssignmentRow, PlantRow, SampleRow, TankRow
from tankapi.level import (
    CALCULATION_VERSION,
    LOOP_HIGH_UA,
    LOOP_LOW_UA,
    RADAR_LEVEL_SIGNAL_ID,
    LevelResult,
    compute_level,
)
from tankapi.level_config import LevelConfig, LevelConfigError, level_configs_between
from tankapi.liveness import StaleRules, get_stale_rules, update_rate_ms
from tankapi.ownership import OverlappingAssignmentsError, customer_windows
from tankapi.reading_minutes import MINUTES_TABLE, READING_MINUTES
from tankapi.readings import (
    HTTP_NOT_FOUND,
    HTTP_SERVER_ERROR,
    HTTP_UNPROCESSABLE,
    MAX_POINTS,
    MAX_RANGE_S,
    NOT_FOUND,
    QualityName,
    sampled_within,
)
from tankapi.records import Quality, Reading
from tankapi.sample_time import range_bound, to_unix_s
from tankapi.session import SessionDependency
from tankapi.tank_level import LevelState

MINUTE_S = 60
MAX_MINUTE_RANGE_S = 31 * 86_400
MAX_MINUTE_POINTS = 1440

log = logging.getLogger(__name__)
Configs = list[tuple[int, int | None, LevelConfig]]
# One device's time on the tank: device_id and [start, end) inside the asked range.
Stretch = tuple[str, int, int]


class Resolution(str, Enum):
    SECOND = "second"
    MINUTE = "minute"


class Figures(BaseModel):
    level_mm: float
    level_percent: float
    volume_l: float


class Point(BaseModel):
    """One radar reading, or one minute of them starting at ``t``. Figures are null unless
    ``status`` is ``ok``."""

    t: int
    device_id: str
    status: LevelState
    quality: QualityName = Field(description="Of the reading; for a minute, its worst one.")
    value: Figures | None = Field(description="Of the reading, or of the minute's average.")
    min: Figures | None = None
    max: Figures | None = None
    samples: int | None = None
    good_samples: int | None = None
    table_version: int | None = None


class LevelHistory(BaseModel):
    tank_id: int
    resolution: Resolution
    start: int = Field(serialization_alias="from")
    end: int = Field(serialization_alias="to")
    calculation_version: int = CALCULATION_VERSION
    points: list[Point]
    next_from: int | None = Field(None, description="Ask again from here for the rest.")


router = APIRouter()


@router.get("/tanks/{tank_id}/level/history")
def get_level_history(
    session: SessionDependency,
    caller: Annotated[Caller, Depends(require_caller)],
    rules: Annotated[StaleRules, Depends(get_stale_rules)],
    tank_id: Annotated[int, Path(ge=1)],
    start: Annotated[int, Query(alias="from", ge=0, description="Unix seconds, included.")],
    end: Annotated[int, Query(alias="to", ge=0, description="Unix seconds, excluded.")],
    resolution: Resolution,
) -> LevelHistory:
    """The tank's level and volume in ``[from, to)`` at the asked resolution."""
    limit = MAX_RANGE_S if resolution is Resolution.SECOND else MAX_MINUTE_RANGE_S
    if not start < end <= start + limit:
        raise HTTPException(HTTP_UNPROCESSABLE, f"need from < to <= from + {limit}")
    stretches, configs = history_inputs(session, caller, tank_id, start, end)
    next_from = None
    if resolution is Resolution.SECOND:
        points = _second_points(session, stretches, configs, rules)
    else:
        points, next_from = _minute_points(session, stretches, configs)
    return LevelHistory(
        tank_id=tank_id,
        resolution=resolution,
        start=start,
        end=end,
        points=points,
        next_from=next_from,
    )


def history_inputs(
    session: Session, caller: Caller, tank_id: int, start: int, end: int
) -> tuple[list[Stretch], Configs]:
    """Who was on the tank when, and its level configurations; 404 for a tank not theirs."""
    if not tank_visible(session, caller, tank_id):
        raise HTTPException(HTTP_NOT_FOUND, NOT_FOUND)
    try:
        stretches = tank_stretches(session, tank_id, start, end)
        configs = level_configs_between(session, tank_id, start, end)
    except (OverlappingAssignmentsError, LevelConfigError) as error:
        log.error("history refused for tank %s: %s", tank_id, error)
        raise HTTPException(HTTP_SERVER_ERROR, "server error") from None
    return stretches, configs


def minutes_within(since: int, until: int) -> ColumnElement[bool]:
    """A minute that lies wholly in ``[since, until)``."""
    minute = MINUTES_TABLE.c.minute
    return and_(minute >= range_bound(since), minute <= range_bound(max(0, until - MINUTE_S)))


def tank_stretches(session: Session, tank_id: int, start: int, end: int) -> list[Stretch]:
    ends = AssignmentRow.valid_to_unix_s
    query = select(AssignmentRow.device_id, AssignmentRow.valid_from_unix_s, ends).where(
        AssignmentRow.tank_id == tank_id,
        AssignmentRow.valid_from_unix_s < end,
        ends.is_(None) | (ends > start),
    )
    rows = session.execute(query).all()
    customer_id = session.scalar(
        select(PlantRow.customer_id).join(TankRow).where(TankRow.id == tank_id)
    )
    for device_id in {row.device_id for row in rows}:
        # Only for its refusal of overlapping assignments, which could mix two tanks.
        customer_windows(session, device_id, customer_id, start, end)
    return [
        (device, max(start, since), end if until is None else min(end, until))
        for device, since, until in rows
    ]


def _config_at(configs: Configs, t: int) -> LevelConfig | None:
    for since, until, config in configs:
        if since <= t and (until is None or t < until):
            return config if config.calculation_version == CALCULATION_VERSION else None
    return None


def _second_points(
    session: Session, stretches: list[Stretch], configs: Configs, rules: StaleRules
) -> list[Point]:
    stale_after_ms = rules.age_factor * update_rate_ms(RADAR_LEVEL_SIGNAL_ID)
    points: list[Point] = []
    for device_id, since, until in stretches:
        query = (
            select(SampleRow)
            .where(
                SampleRow.device_id == device_id,
                SampleRow.signal_id == RADAR_LEVEL_SIGNAL_ID,
                sampled_within(since, until),
            )
            .order_by(SampleRow.t, SampleRow.sequence)
            .limit(MAX_POINTS + 1)
        )
        for row in session.scalars(query):
            points.append(second_point(row, configs, stale_after_ms))
    if len(points) > MAX_POINTS:
        raise HTTPException(HTTP_UNPROCESSABLE, f"more than {MAX_POINTS} points; narrow the range")
    return sorted(points, key=lambda p: (p.t, p.device_id))


def second_point(row: SampleRow, configs: Configs, stale_after_ms: float) -> Point:
    t, reading = to_unix_s(row.t), row.to_reading()
    point = Point(
        t=t,
        device_id=row.device_id,
        status=LevelState.UNCONFIGURED,
        quality=reading.quality.name.lower(),
        value=None,
    )
    config = _config_at(configs, t)
    if config is None:
        return point
    point.table_version = config.table.version
    result = compute_level(reading, config.table)
    point.status = LevelState(result.status.value)
    # A value the device had not renewed for too long is not shown as good (S-083).
    if point.status is LevelState.OK and reading.age_ms > stale_after_ms:
        point.status = LevelState.STALE
    elif point.status is LevelState.OK:
        point.value = _figures(result)
    return point


def _figures(result: LevelResult) -> Figures:
    return Figures(
        level_mm=result.level_mm,
        level_percent=result.level_percent,
        volume_l=result.volume_l,
    )


def _minute_points(
    session: Session, stretches: list[Stretch], configs: Configs
) -> tuple[list[Point], int | None]:
    # SQLite has no continuous aggregate, so it has no minutes (S-135).
    if not inspect(session.connection()).has_table(READING_MINUTES):
        return [], None
    rows: list[Row] = []
    for device_id, since, until in stretches:
        minute = MINUTES_TABLE.c.minute
        query = (
            select(MINUTES_TABLE)
            .where(
                MINUTES_TABLE.c.device_id == device_id,
                MINUTES_TABLE.c.signal_id == RADAR_LEVEL_SIGNAL_ID,
                minutes_within(since, until),
            )
            .order_by(minute)
            .limit(MAX_MINUTE_POINTS + 1)
        )
        rows += session.execute(query).all()
    rows.sort(key=lambda r: (to_unix_s(r.minute), r.device_id))
    next_from = None
    if len(rows) > MAX_MINUTE_POINTS:
        # A page ends between two minutes, so no device's minute is lost.
        next_from = to_unix_s(rows[MAX_MINUTE_POINTS].minute)
        rows = [r for r in rows[:MAX_MINUTE_POINTS] if to_unix_s(r.minute) < next_from]
    return [minute_point(row, configs) for row in rows], next_from


def minute_point(row: Row, configs: Configs) -> Point:
    t = to_unix_s(row.minute)
    worst = Quality(row.worst_quality)
    point = Point(
        t=t,
        device_id=row.device_id,
        status=LevelState.UNCONFIGURED,
        quality=worst.name.lower(),
        value=None,
        samples=row.samples,
        good_samples=row.good_samples,
    )
    config = _config_at(configs, t)
    if config is None:
        return point
    point.table_version = config.table.version
    if not row.good_samples:
        bad = compute_level(Reading(RADAR_LEVEL_SIGNAL_ID, worst, 0, None), config.table)
        point.status = LevelState(bad.status.value)
        return point
    # One sample outside the loop range leaves the whole minute without figures.
    if row.min_value < LOOP_LOW_UA or row.max_value > LOOP_HIGH_UA:
        point.status = LevelState.OUT_OF_RANGE
        return point
    results = [
        compute_level(Reading(RADAR_LEVEL_SIGNAL_ID, Quality.GOOD, 0, ua), config.table)
        for ua in (round(row.avg_value), row.min_value, row.max_value)
    ]
    failed = next((r for r in results if r.status.value != LevelState.OK.value), None)
    if failed is not None:
        point.status = LevelState(failed.status.value)
        return point
    point.status = LevelState.OK
    point.value, point.min, point.max = map(_figures, results)
    return point
