"""Per-plant and per-tank quota enforcement (S-120).

Limits are set per customer as max_devices and max_records_per_day. The backend
checks these on ingest and returns HTTP 429 (Too Many Requests) when exceeded.

Limits reset daily (UTC 00:00). The limits themselves are stored as JSON on the
Plant and Tank rows. The scans of the day are not counted again for every message: the
store keeps a count per device and day (S-190), and the check adds up those of the plant's
or tank's devices.
"""

from __future__ import annotations

import json

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from tankapi.db import AssignmentRow, DailyScanCountRow, PlantRow, TankRow
from tankapi.liveness import server_now
from tankapi.sample_time import day_start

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


def count_plant_records_today(session: Session, plant_id: int) -> int:
    """Count scans stored today for all tanks in a plant."""
    return _count_today(session, select(TankRow.id).where(TankRow.plant_id == plant_id))


def count_tank_records_today(session: Session, tank_id: int) -> int:
    """Count scans stored today for a tank."""
    return _count_today(session, [tank_id])


def _count_today(session: Session, tank_ids: Select[tuple[int]] | list[int]) -> int:
    """The scans since 00:00 UTC of the devices now on these tanks."""
    device_ids = select(AssignmentRow.device_id).where(
        AssignmentRow.tank_id.in_(tank_ids),
        AssignmentRow.valid_to_unix_s.is_(None),
    )
    query = select(func.sum(DailyScanCountRow.scans)).where(
        DailyScanCountRow.device_id.in_(device_ids),
        DailyScanCountRow.day_start_unix_s >= day_start(int(server_now())),
    )
    return int(session.scalar(query) or 0)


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
