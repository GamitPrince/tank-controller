"""The caller's plants with their tanks and the devices on them now (S-213).

``GET /v1/plants?limit=<n>`` lets the dashboard fill its choice of plant and tank
from one request. It is read-only: the router has no other method, and nothing here
writes to the database or sends anything to a device.

A plant without tanks and a tank without a device are listed too. A device is on a
tank while its assignment has no end, as in ``ownership.owner_now``, so one that
moved away is not shown with its old tank. A tank may hold several devices unless
its limit says otherwise (S-209), so ``device_ids`` is a list and no device is
picked or hidden ``[Confirm]``.

The order is customer, plant, tank, each by number, which a new name does not
change. ``limit`` counts the tanks, and a plant without tanks as one; ``more`` says
that the list was cut, possibly in the middle of a plant. Two queries answer it,
whatever the number of tanks.

Scoping follows S-078: service sees every customer's plants, which is why each plant
carries its ``customer_id``, and any other caller only their own customer's. A
customer without plants gets an empty list. Every service request is recorded in the
audit trail (S-080).
"""

from itertools import groupby
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from tankapi.auth import Caller, Role, require_caller
from tankapi.db import AssignmentRow, PlantRow, TankRow
from tankapi.session import SessionDependency

MAX_TANKS = 1000


class Tank(BaseModel):
    """One tank and what is on it now."""

    id: int
    name: str
    device_ids: list[str] = Field(description="The devices on the tank now; empty when none.")


class Plant(BaseModel):
    """One plant with its tanks."""

    id: int
    customer_id: int
    name: str
    tanks: list[Tank]


class PlantList(BaseModel):
    """What the plant list endpoint returns."""

    plants: list[Plant]
    more: bool = Field(description="Whether the limit left out tanks or plants.")


router = APIRouter()
CallerDependency = Annotated[Caller, Depends(require_caller)]


@router.get("/plants")
def get_plants(
    session: SessionDependency,
    caller: CallerDependency,
    limit: Annotated[int, Query(ge=1, le=MAX_TANKS)] = MAX_TANKS,
) -> PlantList:
    """The plants and tanks the caller may see, at most ``limit`` tanks."""
    query = (
        _visible(select(PlantRow, TankRow), caller)
        .outerjoin(TankRow, TankRow.plant_id == PlantRow.id)
        .order_by(PlantRow.customer_id, PlantRow.id, TankRow.id)
        .limit(limit + 1)
    )
    rows = session.execute(query).all()
    shown = rows[:limit]
    devices = _devices_now(session, [tank.id for _, tank in shown if tank is not None])
    plants = [
        Plant(
            id=plant.id,
            customer_id=plant.customer_id,
            name=plant.name,
            tanks=[
                Tank(id=tank.id, name=tank.name, device_ids=devices.get(tank.id, []))
                for _, tank in group
                if tank is not None
            ],
        )
        for plant, group in groupby(shown, key=lambda row: row[0])
    ]
    return PlantList(plants=plants, more=len(rows) > limit)


def _visible(query: Select, caller: Caller) -> Select:
    """Only the plants and tanks the caller may see. A limit of a user to some plants or
    tanks (ADR-0008 decision 3) does not exist yet; for this list it belongs here."""
    if caller.role is Role.SERVICE:
        return query
    return query.where(PlantRow.customer_id == caller.customer_id)


def _devices_now(session: Session, tank_ids: list[int]) -> dict[int, list[str]]:
    """The devices whose open assignment is on each of the tanks, in the order of their IDs."""
    query = (
        select(AssignmentRow.tank_id, AssignmentRow.device_id)
        .where(AssignmentRow.tank_id.in_(tank_ids), AssignmentRow.valid_to_unix_s.is_(None))
        .order_by(AssignmentRow.device_id)
    )
    devices: dict[int, list[str]] = {}
    for tank_id, device_id in session.execute(query):
        devices.setdefault(tank_id, []).append(device_id)
    return devices
