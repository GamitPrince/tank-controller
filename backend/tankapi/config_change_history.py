"""Reading one tank's settings change log back (S-108).

``GET /v1/tanks/{tank_id}/config-changes?from=<t>&to=<t>&limit=<n>`` returns the
``config_changes`` rows (S-101) that S-102 and S-103 recorded for the tank whose
server time ``at_unix_ms`` is in ``[from, to)``, newest first, at most ``limit``
of them; ``more`` says whether older ones in the range were left out. It is
read-only: the router has no other method, and nothing here writes to the
database or sends anything to a device. The change log is advisory cloud history,
never a trip or interlock (AGENTS.md section 1).

Since S-209 a tank's log also holds the devices claimed for it, moved to it and moved away
from it, and the limits of the tank and of its plant. ``plant_id`` is set for the plant's
limits only. A claim never names an earlier customer's tank: it has no ``before`` then.

``from`` and ``to`` are Unix **milliseconds** ``[Confirm]`` 1, matching the
stored ``at_unix_ms`` column; this differs from ``alarm_history``, whose range is
in seconds because ``alarm_events.unix_time_s`` is seconds.

Each row carries what S-101 stored: who made the change (``subject`` and
``role``), its ``kind`` (see ``ChangeKind``), the
closed and opened row IDs, and the values ``before`` and ``after`` parsed from
their JSON text into structured values ``[Confirm]`` 2. Either value may be null
(a created change has no ``before``, a removal no ``after``), never both.

Scoping follows S-091 for a tank: a service caller sees every tank, and any
other caller only the tanks of their own customer. Another customer's tank
answers exactly as an unknown one does, so IDs cannot be probed. Read access
matches the alarm-history endpoint ``[Confirm]`` 3: any of the caller's roles for
their own customer's tanks, plus service for all, even though editing is admin
and service only (S-101). Every service request is recorded in the audit trail
with the tank ID (S-080).
"""

import json
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, Field
from sqlalchemy import ColumnElement, and_, or_, select

from tankapi.alarm_history import tank_visible
from tankapi.auth import Caller, Role, require_caller
from tankapi.db import AssignmentRow, ConfigChangeRow, PlantRow, TankRow
from tankapi.ownership import plants_seen_by
from tankapi.readings import HTTP_NOT_FOUND, HTTP_UNPROCESSABLE, NOT_FOUND
from tankapi.session import SessionDependency

# Thirty-one days per request: a month's changes in one call, mirroring S-091.
MAX_RANGE_MS = 31 * 86_400 * 1_000
MAX_CHANGES = 1000

ChangeKind = Literal["alarm_threshold", "level_configuration", "device_assignment", "limits"]


class ConfigChange(BaseModel):
    """One recorded change; ``before``/``after`` are null exactly one at a time, never both."""

    id: int
    at: int
    subject: str
    role: Role
    kind: ChangeKind
    plant_id: int | None
    before_row_id: int | None
    after_row_id: int | None
    before: Any | None
    after: Any | None


class ConfigChangeHistory(BaseModel):
    """What the change-log endpoint returns, newest first; ``at`` is Unix milliseconds."""

    tank_id: int
    start: int = Field(serialization_alias="from")
    end: int = Field(serialization_alias="to")
    changes: list[ConfigChange]
    more: bool


router = APIRouter()
CallerDependency = Annotated[Caller, Depends(require_caller)]


@router.get("/tanks/{tank_id}/config-changes")
def get_config_change_history(
    session: SessionDependency,
    caller: CallerDependency,
    tank_id: Annotated[int, Path(ge=1)],
    start: Annotated[int, Query(alias="from", ge=0, description="Unix milliseconds, included.")],
    end: Annotated[int, Query(alias="to", ge=0, description="Unix milliseconds, excluded.")],
    limit: Annotated[int, Query(ge=1, le=MAX_CHANGES)] = MAX_CHANGES,
) -> ConfigChangeHistory:
    """The tank's settings changes in ``[from, to)``, newest first, at most ``limit``."""
    if not start < end <= start + MAX_RANGE_MS:
        raise HTTPException(HTTP_UNPROCESSABLE, f"need from < to <= from + {MAX_RANGE_MS}")
    if not tank_visible(session, caller, tank_id):
        raise HTTPException(HTTP_NOT_FOUND, NOT_FOUND)
    at = ConfigChangeRow.at_unix_ms
    query = (
        select(ConfigChangeRow)
        .where(_concerns(tank_id, caller), at >= start, at < end)
        .order_by(at.desc(), ConfigChangeRow.id.desc())
        .limit(limit + 1)
    )
    rows = session.scalars(query).all()
    return ConfigChangeHistory(
        tank_id=tank_id,
        start=start,
        end=end,
        changes=[_change(row) for row in rows[:limit]],
        more=len(rows) > limit,
    )


def _concerns(tank_id: int, caller: Caller) -> ColumnElement[bool]:
    """Changes of the tank itself, of its plant, and devices moved away from it.

    A move is stored once, with the new tank; the assignment it closed names the old one.
    The plant's changes are left out for a user who may see this tank but not the plant (S-221).
    """
    plant = (
        select(PlantRow.id)
        .join(TankRow, TankRow.plant_id == PlantRow.id)
        .where(TankRow.id == tank_id, plants_seen_by(caller))
        .scalar_subquery()
    )
    on_this_tank = select(AssignmentRow.id).where(AssignmentRow.tank_id == tank_id)
    moved_away = and_(
        ConfigChangeRow.kind == "device_assignment", ConfigChangeRow.before_row_id.in_(on_this_tank)
    )
    return or_(ConfigChangeRow.tank_id == tank_id, ConfigChangeRow.plant_id == plant, moved_away)


def _change(row: ConfigChangeRow) -> ConfigChange:
    return ConfigChange(
        id=row.id,
        at=row.at_unix_ms,
        subject=row.subject,
        role=row.role,
        kind=row.kind,
        plant_id=row.plant_id,
        before_row_id=row.before_row_id,
        after_row_id=row.after_row_id,
        before=_parsed(row.before),
        after=_parsed(row.after),
    )


def _parsed(value: str | None) -> Any | None:
    """The JSON text S-101 stored, as a structured value; null stays null."""
    return None if value is None else json.loads(value)
