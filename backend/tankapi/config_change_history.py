"""Reading one tank's settings change log back (S-108).

``GET /v1/tanks/{tank_id}/config-changes?from=<t>&to=<t>&limit=<n>`` returns the
``config_changes`` rows (S-101) that S-102 and S-103 recorded for the tank whose
server time ``at_unix_ms`` is in ``[from, to)``, newest first, at most ``limit``
of them; ``more`` says whether older ones in the range were left out. It is
read-only: the router has no other method, and nothing here writes to the
database or sends anything to a device. The change log is advisory cloud history,
never a trip or interlock (AGENTS.md section 1).

``from`` and ``to`` are Unix **milliseconds** ``[Confirm]`` 1, matching the
stored ``at_unix_ms`` column; this differs from ``alarm_history``, whose range is
in seconds because ``alarm_events.unix_time_s`` is seconds.

Each row carries what S-101 stored: who made the change (``subject`` and
``role``), its ``kind`` (``alarm_threshold`` or ``level_configuration``), the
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
from sqlalchemy import select
from sqlalchemy.orm import Session

from tankapi.alarm_history import tank_visible
from tankapi.auth import Caller, Role, require_caller
from tankapi.db import ConfigChangeRow
from tankapi.readings import HTTP_NOT_FOUND, HTTP_UNPROCESSABLE, NOT_FOUND
from tankapi.session import get_session

# Thirty-one days per request: a month's changes in one call, mirroring S-091.
MAX_RANGE_MS = 31 * 86_400 * 1_000
MAX_CHANGES = 1000

ChangeKind = Literal["alarm_threshold", "level_configuration"]


class ConfigChange(BaseModel):
    """One recorded change; ``before``/``after`` are null exactly one at a time, never both."""

    id: int
    at: int
    subject: str
    role: Role
    kind: ChangeKind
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
SessionDependency = Annotated[Session, Depends(get_session)]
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
        .where(ConfigChangeRow.tank_id == tank_id, at >= start, at < end)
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


def _change(row: ConfigChangeRow) -> ConfigChange:
    return ConfigChange(
        id=row.id,
        at=row.at_unix_ms,
        subject=row.subject,
        role=row.role,
        kind=row.kind,
        before_row_id=row.before_row_id,
        after_row_id=row.after_row_id,
        before=_parsed(row.before),
        after=_parsed(row.after),
    )


def _parsed(value: str | None) -> Any | None:
    """The JSON text S-101 stored, as a structured value; null stays null."""
    return None if value is None else json.loads(value)
