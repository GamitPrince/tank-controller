"""Setting and getting per-plant and per-tank limits (S-120).

``GET /v1/plants/{plant_id}/limits`` and ``GET /v1/tanks/{tank_id}/limits``
retrieve the quota limits (max_devices, max_records_per_day) or return defaults
if none are set.

``POST /v1/plants/{plant_id}/limits`` and ``POST /v1/tanks/{tank_id}/limits``
set the limits from now on. The daily limit is enforced on ingest with 429 (Too Many
Requests), the number of devices at a claim with 409 (S-209). Each change is written to
``config_changes`` in the same transaction; setting the same limits again changes nothing.

Every role of the customer may read the limits. Only its admin may set them (S-203): ADR-0008
decision 3 gives settings to the admin, and operator and maintenance read.
"""

from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from tankapi.alarm_history import tank_visible
from tankapi.auth import Caller, Role, require_caller
from tankapi.db import PlantRow, TankRow
from tankapi.limits import (
    get_plant_limits,
    get_tank_limits,
    set_plant_limits,
    set_tank_limits,
)
from tankapi.ownership import plants_seen_by
from tankapi.session import SessionDependency
from tankapi.settings_edit import now_ms, record_change

KIND = "limits"


class LimitsRequest(BaseModel):
    """Quota limits: max devices and max records per day."""

    model_config = ConfigDict(extra="forbid")

    max_devices: int = Field(ge=1)
    max_records_per_day: int = Field(ge=1)


class LimitsResponse(LimitsRequest):
    """The limits now in force."""

    pass


router = APIRouter()
CallerDependency = Annotated[Caller, Depends(require_caller)]


@router.get("/plants/{plant_id}/limits")
def get_limits(
    session: SessionDependency,
    caller: CallerDependency,
    plant_id: Annotated[int, Path(ge=1)],
) -> LimitsResponse:
    """Retrieve quota limits for a plant."""
    _require_plant_access(session, caller, plant_id)
    limits = get_plant_limits(session, plant_id)
    return LimitsResponse(**limits)


@router.post("/plants/{plant_id}/limits")
def set_limits(
    session: SessionDependency,
    caller: CallerDependency,
    plant_id: Annotated[int, Path(ge=1)],
    body: LimitsRequest,
) -> LimitsResponse:
    """Set quota limits for a plant."""
    _require_admin(caller)
    _require_plant_access(session, caller, plant_id)
    before = _lock_and_read(session, PlantRow, plant_id, get_plant_limits)
    after = (plant_id, body.model_dump())
    if before != after:
        set_plant_limits(session, plant_id, body.max_devices, body.max_records_per_day)
        record_change(session, caller, now_ms(), None, KIND, before, after, plant_id=plant_id)
        session.commit()
    return LimitsResponse(**body.model_dump())


@router.get("/tanks/{tank_id}/limits")
def get_tank_limits_endpoint(
    session: SessionDependency,
    caller: CallerDependency,
    tank_id: Annotated[int, Path(ge=1)],
) -> LimitsResponse:
    """Retrieve quota limits for a tank."""
    _require_tank_access(session, caller, tank_id)
    limits = get_tank_limits(session, tank_id)
    return LimitsResponse(**limits)


@router.post("/tanks/{tank_id}/limits")
def set_tank_limits_endpoint(
    session: SessionDependency,
    caller: CallerDependency,
    tank_id: Annotated[int, Path(ge=1)],
    body: LimitsRequest,
) -> LimitsResponse:
    """Set quota limits for a tank."""
    _require_admin(caller)
    _require_tank_access(session, caller, tank_id)
    before = _lock_and_read(session, TankRow, tank_id, get_tank_limits)
    after = (tank_id, body.model_dump())
    if before != after:
        set_tank_limits(session, tank_id, body.max_devices, body.max_records_per_day)
        record_change(session, caller, now_ms(), tank_id, KIND, before, after)
        session.commit()
    return LimitsResponse(**body.model_dump())


def _lock_and_read(
    session: Session,
    table: type[PlantRow] | type[TankRow],
    row_id: int,
    read: Callable[[Session, int], dict[str, int]],
) -> tuple[int, dict[str, int]] | None:
    """The limits set until now, or ``None`` while the defaults apply.

    The lock keeps the row as it is until the commit, so of two changes at the same time the
    second one records the first one's values as its ``before``.
    """
    row = session.get(table, row_id, with_for_update={"key_share": True}, populate_existing=True)
    return None if row.limits is None else (row_id, read(session, row_id))


def _require_admin(caller: Caller) -> None:
    """Verify the caller may change limits."""
    if caller.role is not Role.ADMIN:
        raise HTTPException(status_code=403, detail="Forbidden")


def _require_plant_access(session: Session, caller: Caller, plant_id: int) -> None:
    """Verify the caller's customer owns the plant, and the caller's limit holds all of it."""
    query = select(PlantRow.id).where(PlantRow.id == plant_id, plants_seen_by(caller))
    if caller.role is Role.SERVICE or session.scalar(query) is None:
        raise HTTPException(status_code=403, detail="Forbidden")


def _require_tank_access(session: Session, caller: Caller, tank_id: int) -> None:
    """Verify the caller's customer owns the tank, and it is inside the caller's limit."""
    if not session.get(TankRow, tank_id):
        raise HTTPException(status_code=404, detail="Tank not found")
    if caller.role is Role.SERVICE or not tank_visible(session, caller, tank_id):
        raise HTTPException(status_code=403, detail="Forbidden")
