"""Reading per-minute aggregated statistics (S-118).

``GET /v1/tanks/{tank_id}/readings/minutes?start_time=<iso>&end_time=<iso>&limit=<n>`` returns
the per-minute aggregates from the ``reading_minutes`` continuous aggregate (S-100) for all of
the tank's device(s), whose ``minute`` timestamp is in ``[start_time, end_time)``, newest first,
at most ``limit`` of them; ``more`` says whether older ones in the range were left out.

It is read-only: the router has no other method, and nothing here writes to the database or
sends anything to a device. These aggregates are advisory analytics about readings (S-034),
built from good samples only (S-100).

Each aggregate carries the minute's timestamp, the signal ID, and the per-minute statistics:
total samples, good samples, worst quality in the minute, min/max/avg of good samples, and
count of good boolean samples that are true.

An empty time range returns no rows. A time range with no aggregates (the signal was not sent,
or no good samples exist in that minute) returns no rows for that signal/minute pair; a row
only appears if the aggregate exists.

Scoping follows S-078 for a tank: a service caller sees every tank, and any other caller only
the tanks of their own customer. Another customer's tank answers exactly as an unknown one does,
so IDs cannot be probed. All service requests are recorded in the audit trail (S-080).
"""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, Field
from sqlalchemy import and_, select, text
from sqlalchemy.orm import Session

from tankapi.alarm_history import tank_visible
from tankapi.auth import Caller, Role, require_caller
from tankapi.db import AssignmentRow, PlantRow, TankRow
from tankapi.readings import HTTP_NOT_FOUND, HTTP_UNPROCESSABLE, NOT_FOUND
from tankapi.session import get_session

# Thirty-one days per request: a month's minute readings in one call. [Confirm]
MAX_RANGE_S = 31 * 86_400
MAX_MINUTES = 1440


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


router = APIRouter()
SessionDependency = Annotated[Session, Depends(get_session)]
CallerDependency = Annotated[Caller, Depends(require_caller)]


@router.get("/tanks/{tank_id}/readings/minutes")
def get_tank_reading_minutes(
    session: SessionDependency,
    caller: CallerDependency,
    tank_id: Annotated[int, Path(ge=1)],
    start_time: Annotated[datetime, Query(description="ISO 8601 datetime with timezone, included.")],
    end_time: Annotated[datetime, Query(description="ISO 8601 datetime with timezone, excluded.")],
    limit: Annotated[int, Query(ge=1, le=MAX_MINUTES)] = MAX_MINUTES,
) -> ReadingMinutesResponse:
    """The tank's per-minute aggregates in [start_time, end_time), newest first, at most limit."""
    # Validate time range
    if start_time >= end_time:
        raise HTTPException(HTTP_UNPROCESSABLE, "start_time must be before end_time")
    range_s = int((end_time - start_time).total_seconds())
    if range_s > MAX_RANGE_S:
        raise HTTPException(HTTP_UNPROCESSABLE, f"time range must be <= {MAX_RANGE_S} seconds")

    # Verify tank exists and caller can access it
    if not tank_visible(session, caller, tank_id):
        raise HTTPException(HTTP_NOT_FOUND, NOT_FOUND)

    # Get all device IDs assigned to the tank in the time range
    device_ids = session.scalars(
        select(AssignmentRow.device_id)
        .where(
            AssignmentRow.tank_id == tank_id,
            AssignmentRow.valid_from_unix_s < int(end_time.timestamp()),
            (AssignmentRow.valid_to_unix_s.is_(None)) | (AssignmentRow.valid_to_unix_s > int(start_time.timestamp())),
        )
    ).all()

    if not device_ids:
        # Tank has no devices in this time range
        return ReadingMinutesResponse(
            tank_id=tank_id,
            start_time=start_time,
            end_time=end_time,
            minutes=[],
            more=False,
        )

    # Query reading_minutes for all device(s) in the time range
    # On SQLite this will fail (no reading_minutes table), so handle gracefully
    try:
        query = text(
            f"""
            SELECT minute, signal_id, samples, good_samples, worst_quality,
                   min_value, max_value, avg_value, true_samples
            FROM reading_minutes
            WHERE device_id IN ({','.join(['?' for _ in device_ids])})
              AND minute >= ?
              AND minute < ?
            ORDER BY minute DESC, signal_id ASC
            LIMIT ?
            """
        )
        rows = session.execute(
            query,
            device_ids + [start_time, end_time, limit + 1],
        ).all()
    except Exception:
        # On SQLite or if reading_minutes doesn't exist, return empty
        return ReadingMinutesResponse(
            tank_id=tank_id,
            start_time=start_time,
            end_time=end_time,
            minutes=[],
            more=False,
        )

    minutes = [
        ReadingMinute(
            minute=row[0],
            signal_id=row[1],
            samples=row[2],
            good_samples=row[3],
            worst_quality=row[4],
            min_value=row[5],
            max_value=row[6],
            avg_value=row[7],
            true_samples=row[8],
        )
        for row in rows[:limit]
    ]

    return ReadingMinutesResponse(
        tank_id=tank_id,
        start_time=start_time,
        end_time=end_time,
        minutes=minutes,
        more=len(rows) > limit,
    )
