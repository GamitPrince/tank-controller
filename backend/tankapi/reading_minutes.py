"""Reading per-minute aggregated statistics (S-118).

``GET /v1/tanks/{tank_id}/readings/minutes?start_time=<iso>&end_time=<iso>&limit=<n>`` returns
the per-minute aggregates from the ``reading_minutes`` continuous aggregate (S-100) for all of
the tank's device(s), whose ``minute`` timestamp is in ``[start_time, end_time)``, newest first,
at most ``limit`` of them; ``more`` says whether older ones in the range were left out.

A minute is returned only if the device was on this tank for all of it (S-219), so no
reading of another tank, which may be another customer's, gets in.

It is read-only: the router has no other method, and nothing here writes to the database or
sends anything to a device. These aggregates are advisory analytics about readings (S-034),
built from good samples only (S-100).

Each aggregate carries the minute's timestamp, the signal ID, and the per-minute statistics:
total samples, good samples, worst quality in the minute, min/max/avg of good samples, and
count of good boolean samples that are true.

A time range with no aggregates returns no rows; a row only appears if the aggregate has it.
Where the aggregate does not exist (SQLite, which has no TimescaleDB) the answer is empty;
any other database error is raised, never answered as an empty list (S-135).

Scoping follows S-078 for a tank: a service caller sees every tank, and any other caller only
the tanks of their own customer. Another customer's tank answers exactly as an unknown one does,
so IDs cannot be probed. All service requests are recorded in the audit trail (S-080).
"""

import logging
import math
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel
from sqlalchemy import (
    BigInteger,
    DateTime,
    Float,
    Row,
    Select,
    SmallInteger,
    String,
    and_,
    column,
    inspect,
    or_,
    select,
    table,
)
from sqlalchemy.orm import Session

from tankapi.alarm_history import tank_visible
from tankapi.auth import Caller, require_caller
from tankapi.ownership import OverlappingAssignmentsError, Stretch, tank_stretches
from tankapi.readings import (
    HTTP_NOT_FOUND,
    HTTP_SERVER_ERROR,
    HTTP_UNPROCESSABLE,
    NOT_FOUND,
)
from tankapi.sample_time import range_bound
from tankapi.session import SessionDependency

# Thirty-one days per request: a month's minute readings in one call. [Confirm]
MAX_RANGE_S = 31 * 86_400
MAX_MINUTES = 1440
MINUTE_S = 60
READING_MINUTES = "reading_minutes"
# The continuous aggregate of migration 0009; no model, since nothing but TimescaleDB writes it.
MINUTES_TABLE = table(
    READING_MINUTES,
    column("device_id", String),
    column("minute", DateTime(timezone=True)),
    column("signal_id", BigInteger),
    column("samples", BigInteger),
    column("good_samples", BigInteger),
    column("worst_quality", SmallInteger),
    column("min_value", BigInteger),
    column("max_value", BigInteger),
    column("avg_value", Float),
    column("true_samples", BigInteger),
)


class ReadingMinute(BaseModel):
    """One minute's aggregated readings for a signal."""

    minute: datetime
    signal_id: int
    samples: int
    good_samples: int
    worst_quality: int
    min_value: int | None
    max_value: int | None
    avg_value: float | None
    true_samples: int


class ReadingMinutesResponse(BaseModel):
    """What the readings/minutes endpoint returns, newest first."""

    tank_id: int
    start_time: datetime
    end_time: datetime
    minutes: list[ReadingMinute]
    more: bool


log = logging.getLogger(__name__)
router = APIRouter()
CallerDependency = Annotated[Caller, Depends(require_caller)]


@router.get("/tanks/{tank_id}/readings/minutes")
def get_tank_reading_minutes(
    session: SessionDependency,
    caller: CallerDependency,
    tank_id: Annotated[int, Path(ge=1)],
    start_time: Annotated[
        datetime, Query(description="ISO 8601 datetime with timezone, included.")
    ],
    end_time: Annotated[datetime, Query(description="ISO 8601 datetime with timezone, excluded.")],
    limit: Annotated[int, Query(ge=1, le=MAX_MINUTES)] = MAX_MINUTES,
) -> ReadingMinutesResponse:
    """The tank's per-minute aggregates in [start_time, end_time), newest first, at most limit."""
    if start_time.tzinfo is None or end_time.tzinfo is None:
        raise HTTPException(HTTP_UNPROCESSABLE, "start_time and end_time need a timezone")
    if start_time >= end_time:
        raise HTTPException(HTTP_UNPROCESSABLE, "start_time must be before end_time")
    range_s = int((end_time - start_time).total_seconds())
    if range_s > MAX_RANGE_S:
        raise HTTPException(HTTP_UNPROCESSABLE, f"time range must be <= {MAX_RANGE_S} seconds")

    if not tank_visible(session, caller, tank_id):
        raise HTTPException(HTTP_NOT_FOUND, NOT_FOUND)

    stretches = _stretches(session, tank_id, start_time, end_time)
    if not stretches or not _aggregate_exists(session):
        return _response(tank_id, start_time, end_time, [], more=False)

    rows = session.execute(_minutes_query(stretches, start_time, end_time, limit)).all()
    minutes = [_minute(row) for row in rows[:limit]]
    return _response(tank_id, start_time, end_time, minutes, more=len(rows) > limit)


def _stretches(session: Session, tank_id: int, start: datetime, end: datetime) -> list[Stretch]:
    # One minute past the end, so a stretch is not cut off inside the last asked minute.
    since, until = math.floor(start.timestamp()), math.ceil(end.timestamp()) + MINUTE_S
    try:
        return tank_stretches(session, tank_id, since, until)
    except OverlappingAssignmentsError as error:
        log.error("reading minutes refused for tank %s: %s", tank_id, error)
        raise HTTPException(HTTP_SERVER_ERROR, "server error") from None


def _aggregate_exists(session: Session) -> bool:
    """False only where S-100 made no aggregate (SQLite); any other failure is raised."""
    return inspect(session.connection()).has_table(READING_MINUTES)


def _minutes_query(stretches: list[Stretch], start: datetime, end: datetime, limit: int) -> Select:
    device, minute = MINUTES_TABLE.c.device_id, MINUTES_TABLE.c.minute
    wholly_on_tank = (
        and_(
            device == device_id,
            minute >= range_bound(since),
            minute <= range_bound(max(0, until - MINUTE_S)),
        )
        for device_id, since, until in stretches
    )
    # One row past the limit says whether older rows were left out.
    return (
        select(*MINUTES_TABLE.c[tuple(ReadingMinute.model_fields)])
        .where(
            or_(*wholly_on_tank),
            minute >= start.astimezone(UTC),
            minute < end.astimezone(UTC),
        )
        .order_by(minute.desc(), MINUTES_TABLE.c.signal_id)
        .limit(limit + 1)
    )


def _minute(row: Row) -> ReadingMinute:
    minute = ReadingMinute.model_validate(row._asdict())
    if minute.minute.tzinfo is None:
        # SQLite keeps no offset; the aggregate's buckets are UTC (S-100).
        minute.minute = minute.minute.replace(tzinfo=UTC)
    return minute


def _response(
    tank_id: int, start: datetime, end: datetime, minutes: list[ReadingMinute], *, more: bool
) -> ReadingMinutesResponse:
    return ReadingMinutesResponse(
        tank_id=tank_id, start_time=start, end_time=end, minutes=minutes, more=more
    )
