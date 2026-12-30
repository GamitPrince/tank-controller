"""Per-plant and per-tank quota enforcement (S-120).

Limits are set per customer as max_devices and max_records_per_day. The backend
checks these on ingest and returns HTTP 429 (Too Many Requests) when exceeded.

Limits reset daily (UTC 00:00). The limits themselves are stored as JSON on the
Plant and Tank rows; the counter is derived at request time by counting scans
from the current UTC day.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from tankapi.db import PlantRow, ScanRow, TankRow
from tankapi.liveness import server_now

# Default limits when none are set.
DEFAULT_MAX_DEVICES = 10000
DEFAULT_MAX_RECORDS_PER_DAY = 10_000_000


def get_plant_limits(session: Session, plant_id: int) -> dict[str, int]:
    """Retrieve limits for a plant, or defaults if not set."""
    plant = session.get(PlantRow, plant_id)
    if not plant or not plant.limits:
        return {
            "max_devices": DEFAULT_MAX_DEVICES,
            "max_records_per_day": DEFAULT_MAX_RECORDS_PER_DAY,
        }
    try:
        limits = json.loads(plant.limits) if isinstance(plant.limits, str) else plant.limits
        return {
            "max_devices": limits.get("max_devices", DEFAULT_MAX_DEVICES),
            "max_records_per_day": limits.get("max_records_per_day", DEFAULT_MAX_RECORDS_PER_DAY),
        }
    except (json.JSONDecodeError, TypeError):
        return {
            "max_devices": DEFAULT_MAX_DEVICES,
            "max_records_per_day": DEFAULT_MAX_RECORDS_PER_DAY,
        }


def get_tank_limits(session: Session, tank_id: int) -> dict[str, int]:
    """Retrieve limits for a tank, or defaults if not set."""
    tank = session.get(TankRow, tank_id)
    if not tank or not tank.limits:
        return {
            "max_devices": DEFAULT_MAX_DEVICES,
            "max_records_per_day": DEFAULT_MAX_RECORDS_PER_DAY,
        }
    try:
        limits = json.loads(tank.limits) if isinstance(tank.limits, str) else tank.limits
        return {
            "max_devices": limits.get("max_devices", DEFAULT_MAX_DEVICES),
            "max_records_per_day": limits.get("max_records_per_day", DEFAULT_MAX_RECORDS_PER_DAY),
        }
    except (json.JSONDecodeError, TypeError):
        return {
            "max_devices": DEFAULT_MAX_DEVICES,
            "max_records_per_day": DEFAULT_MAX_RECORDS_PER_DAY,
        }


def set_plant_limits(
    session: Session, plant_id: int, max_devices: int, max_records_per_day: int
) -> None:
    """Set limits on a plant."""
    plant = session.get(PlantRow, plant_id)
    if plant:
        plant.limits = json.dumps(
            {
                "max_devices": max_devices,
                "max_records_per_day": max_records_per_day,
            }
        )


def set_tank_limits(
    session: Session, tank_id: int, max_devices: int, max_records_per_day: int
) -> None:
    """Set limits on a tank."""
    tank = session.get(TankRow, tank_id)
    if tank:
        tank.limits = json.dumps(
            {
                "max_devices": max_devices,
                "max_records_per_day": max_records_per_day,
            }
        )


def _today_start_unix_s() -> int:
    """Unix seconds at the start of today in UTC (00:00:00 UTC)."""
    now = datetime.fromtimestamp(server_now(), UTC)
    return int(now.replace(hour=0, minute=0, second=0, microsecond=0).timestamp())


def count_plant_records_today(session: Session, plant_id: int) -> int:
    """Count readings stored today for all tanks in a plant."""
    from tankapi.db import AssignmentRow

    start_unix_s = _today_start_unix_s()
    tank_ids = session.scalars(select(TankRow.id).where(TankRow.plant_id == plant_id)).all()
    if not tank_ids:
        return 0
    device_ids = session.scalars(
        select(AssignmentRow.device_id).where(
            AssignmentRow.tank_id.in_(tank_ids),
            AssignmentRow.valid_to_unix_s.is_(None),
        )
    ).all()
    if not device_ids:
        return 0
    query = select(func.count(ScanRow.id)).where(
        ScanRow.unix_time_s >= start_unix_s,
        ScanRow.device_id.in_(device_ids),
    )
    return session.scalar(query) or 0


def count_tank_records_today(session: Session, tank_id: int) -> int:
    """Count readings stored today for a tank."""
    from tankapi.db import AssignmentRow

    start_unix_s = _today_start_unix_s()
    device_ids = session.scalars(
        select(AssignmentRow.device_id).where(
            AssignmentRow.tank_id == tank_id,
            AssignmentRow.valid_to_unix_s.is_(None),
        )
    ).all()
    if not device_ids:
        return 0
    query = select(func.count(ScanRow.id)).where(
        ScanRow.unix_time_s >= start_unix_s,
        ScanRow.device_id.in_(device_ids),
    )
    return session.scalar(query) or 0


def check_plant_limit(session: Session, plant_id: int) -> tuple[bool, int, int]:
    """Check if plant's daily record limit is exceeded.

    Returns (is_ok, current_count, limit).
    """
    limits = get_plant_limits(session, plant_id)
    current = count_plant_records_today(session, plant_id)
    limit = limits["max_records_per_day"]
    return current < limit, current, limit


def check_tank_limit(session: Session, tank_id: int) -> tuple[bool, int, int]:
    """Check if tank's daily record limit is exceeded.

    Returns (is_ok, current_count, limit).
    """
    limits = get_tank_limits(session, tank_id)
    current = count_tank_records_today(session, tank_id)
    limit = limits["max_records_per_day"]
    return current < limit, current, limit
