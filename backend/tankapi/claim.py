"""Device claim flow: customer admin claims a device via QR and assigns it to a tank (S-119).

A device is claimed when linked to a tank and customer. The endpoint uses the QR code (device ID)
and tank assignment from ADR-0005 and ADR-0008. Claiming is idempotent: same device + tank twice
succeeds both times. The assignment history is kept in device_assignments (S-073).

A device on another customer's tank is refused with 403, without saying whose it is (S-203).
Once that assignment is closed, the device can be claimed: the readings of its time stay with
the earlier customer. Of two claims at the same time one wins: the database allows one open
assignment per device, and the other claim changes nothing and gets 409.

Each claim and move is written to ``config_changes`` in the same transaction, and a claim that
would pass the device limit of the plant or tank is refused with 409 (S-209). A refused claim
and one that changes nothing are not recorded.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from tankapi.auth import Caller, Role, require_caller
from tankapi.db import DEVICE_ID_MAX_BYTES, AssignmentRow, DeviceRow, PlantRow, TankRow
from tankapi.limits import NoRoomError, require_room
from tankapi.session import SessionDependency
from tankapi.settings_edit import MS_PER_S, now_ms, record_change

HTTP_OK = 200
HTTP_NOT_FOUND = 404
HTTP_FORBIDDEN = 403
HTTP_CONFLICT = 409
NOT_FOUND = "not found"
FORBIDDEN = "forbidden"
SAME_TIME = "claimed at the same time; try again"
KIND = "device_assignment"


class HeldByAnotherCustomerError(Exception):
    """The device is on a tank of another customer."""


class ClaimRequest(BaseModel):
    """Request to claim a device: tank to assign to."""

    model_config = ConfigDict(extra="forbid")

    tank_id: int = Field(ge=1)


class ClaimResponse(BaseModel):
    """Claimed device: its ID and current tank."""

    device_id: str
    tank_id: int


router = APIRouter()
CallerDependency = Annotated[Caller, Depends(require_caller)]


def claim_device(
    session: Session,
    device_id: str,
    tank_id: int,
    caller: Caller,
) -> dict:
    """Claim a device to a tank for the caller's customer, and record it.

    Verify customer owns the tank, create or fetch the device, and link it to the tank.
    Idempotent: calling twice with the same inputs succeeds both times. The caller commits.

    Args:
        session: SQLAlchemy session.
        device_id: The device's ID (from QR code).
        tank_id: Tank to assign the device to.
        caller: Who claims the device.

    Returns:
        Device info dict with device_id and current tank_id.

    Raises:
        ValueError: If tank does not exist or customer does not own it.
        HeldByAnotherCustomerError: If the device is on another customer's tank now.
        NoRoomError: If the tank or its plant already has as many devices as it may.
        IntegrityError: If another claim of the device was stored meanwhile.
    """
    _lock_plant_of(session, tank_id, caller.customer_id)
    old = _open_assignment(session, device_id, caller.customer_id)
    if old and old.tank_id == tank_id:
        # Already claimed to this tank; idempotent success.
        return {"device_id": device_id, "tank_id": tank_id}

    require_room(session, session.get_one(TankRow, tank_id), old.tank_id if old else None)

    if session.get(DeviceRow, device_id) is None:
        session.add(DeviceRow(device_id=device_id))
        session.flush()

    # Create new assignment with a time strictly after any old assignment.
    # If closing an old assignment, ensure valid_to_unix_s > valid_from_unix_s.
    at_ms = now_ms()
    now_unix_s = at_ms // MS_PER_S
    if old and old.valid_from_unix_s >= now_unix_s:
        # Ensure new assignment starts at least 1 second after old one.
        now_unix_s = old.valid_from_unix_s + 1

    if old:
        # Close the old assignment strictly before the new one starts.
        old.valid_to_unix_s = now_unix_s

    new_assignment = AssignmentRow(
        device_id=device_id, tank_id=tank_id, valid_from_unix_s=now_unix_s
    )
    session.add(new_assignment)
    session.flush()
    before = None if old is None else _logged(old)
    record_change(session, caller, at_ms, tank_id, KIND, before, _logged(new_assignment))

    return {"device_id": device_id, "tank_id": tank_id}


def _logged(assignment: AssignmentRow) -> tuple[int, dict[str, str | int]]:
    """What the change log keeps of an assignment: its row ID and its values."""
    return assignment.id, {"device_id": assignment.device_id, "tank_id": assignment.tank_id}


def _lock_plant_of(session: Session, tank_id: int, customer_id: int) -> None:
    """Let one claim at a time into the tank's plant, so that two cannot pass a limit together.

    Everything that a claim decides on is read after this. SQLite has no such lock.
    """
    query = (
        select(PlantRow.id)
        .join(TankRow, TankRow.plant_id == PlantRow.id)
        .where(TankRow.id == tank_id, PlantRow.customer_id == customer_id)
        .with_for_update(key_share=True, of=PlantRow)
    )
    if session.scalar(query) is None:
        raise ValueError(f"Tank {tank_id} not found or not owned by customer {customer_id}")


def _open_assignment(session: Session, device_id: str, customer_id: int) -> AssignmentRow | None:
    """The device's assignment without an end, refused if it is another customer's.

    One query gives the row and its customer, so the row that a move closes is the one checked.
    """
    query = (
        select(AssignmentRow, PlantRow.customer_id)
        .join(TankRow, TankRow.id == AssignmentRow.tank_id)
        .join(PlantRow, PlantRow.id == TankRow.plant_id)
        .where(AssignmentRow.device_id == device_id, AssignmentRow.valid_to_unix_s.is_(None))
    )
    found = session.execute(query).one_or_none()
    if found is None:
        return None
    assignment, holder_id = found
    if holder_id != customer_id:
        raise HeldByAnotherCustomerError
    return assignment


@router.post("/devices/{device_id}/claim", status_code=HTTP_OK)
def claim(
    session: SessionDependency,
    caller: CallerDependency,
    device_id: Annotated[str, Path(max_length=DEVICE_ID_MAX_BYTES)],
    body: ClaimRequest,
) -> ClaimResponse:
    """Claim a device to a tank. Only customer admin role may claim devices."""
    if caller.role != Role.ADMIN:
        raise HTTPException(HTTP_FORBIDDEN, FORBIDDEN)

    try:
        result = claim_device(session, device_id, body.tank_id, caller)
        session.commit()
        return ClaimResponse(**result)
    except ValueError as e:
        raise HTTPException(HTTP_NOT_FOUND, str(e)) from e
    except HeldByAnotherCustomerError as e:
        raise HTTPException(HTTP_FORBIDDEN, FORBIDDEN) from e
    except NoRoomError as e:
        raise HTTPException(HTTP_CONFLICT, str(e)) from e
    except IntegrityError as e:
        raise HTTPException(HTTP_CONFLICT, SAME_TIME) from e
