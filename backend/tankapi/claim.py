"""Device claim flow: customer admin claims a device via QR and assigns it to a tank (S-119).

A device is claimed when linked to a tank and customer. The endpoint uses the QR code (device ID)
and tank assignment from ADR-0005 and ADR-0008. Claiming is idempotent: same device + tank twice
succeeds both times. The assignment history is kept in device_assignments (S-073).

A device on another customer's tank is refused with 403, without saying whose it is (S-203).
Once that assignment is closed, the device can be claimed: the readings of its time stay with
the earlier customer. Of two claims at the same time one wins: the database allows one open
assignment per device, and the other claim changes nothing and gets 409.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from tankapi.auth import Caller, Role, require_caller
from tankapi.db import DEVICE_ID_MAX_BYTES, AssignmentRow, DeviceRow, PlantRow, TankRow
from tankapi.session import SessionDependency

HTTP_OK = 200
HTTP_NOT_FOUND = 404
HTTP_FORBIDDEN = 403
HTTP_CONFLICT = 409
NOT_FOUND = "not found"
FORBIDDEN = "forbidden"
SAME_TIME = "claimed at the same time; try again"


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
    customer_id: int,
) -> dict:
    """Claim a device to a tank for a customer.

    Verify customer owns the tank, create or fetch the device, and link it to the tank.
    Idempotent: calling twice with the same inputs succeeds both times.

    Args:
        session: SQLAlchemy session.
        device_id: The device's ID (from QR code).
        tank_id: Tank to assign the device to.
        customer_id: Customer claiming the device.

    Returns:
        Device info dict with device_id and current tank_id.

    Raises:
        ValueError: If tank does not exist or customer does not own it.
        HeldByAnotherCustomerError: If the device is on another customer's tank now.
        IntegrityError: If another claim of the device was stored meanwhile.
    """
    # Verify tank exists and belongs to customer.
    tank = (
        session.query(TankRow)
        .join(PlantRow, TankRow.plant_id == PlantRow.id)
        .filter(TankRow.id == tank_id, PlantRow.customer_id == customer_id)
        .first()
    )
    if not tank:
        msg = f"Tank {tank_id} not found or not owned by customer {customer_id}"
        raise ValueError(msg)

    old = _open_assignment(session, device_id, customer_id)
    if old and old.tank_id == tank_id:
        # Already claimed to this tank; idempotent success.
        return {"device_id": device_id, "tank_id": tank_id}

    if session.get(DeviceRow, device_id) is None:
        session.add(DeviceRow(device_id=device_id))
        session.flush()

    # Create new assignment with a time strictly after any old assignment.
    # If closing an old assignment, ensure valid_to_unix_s > valid_from_unix_s.
    now_unix_s = int(datetime.now(UTC).timestamp())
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

    return {"device_id": device_id, "tank_id": tank_id}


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
        result = claim_device(session, device_id, body.tank_id, caller.customer_id)
        session.commit()
        return ClaimResponse(**result)
    except ValueError as e:
        raise HTTPException(HTTP_NOT_FOUND, str(e)) from e
    except HeldByAnotherCustomerError as e:
        raise HTTPException(HTTP_FORBIDDEN, FORBIDDEN) from e
    except IntegrityError as e:
        raise HTTPException(HTTP_CONFLICT, SAME_TIME) from e
