"""The FastAPI application.

Phase 1 is read-only: the backend receives and serves plant data and never
sends a command to a device. It serves the health probe (S-066) and, under
the ``/v1`` prefix, the caller's plants and tanks (S-213), the read-only
readings query (S-072) and latest values with their liveness (S-084), a
tank's level over a period (S-217), its readings as CSV (S-220), alarm
history (S-091) and settings change log (S-108), and the writes a person makes,
cloud records only: acknowledging an alarm (S-093) and
setting a tank's alarm thresholds (S-102) and level configuration (S-103),
never sent to a device.
Every ``/v1`` route sits on one router that checks the caller's token first
(S-075) and records every service caller's request in the audit trail (S-080);
``/health`` stays open.
"""

from importlib.metadata import version

from fastapi import APIRouter, Depends, FastAPI
from pydantic import BaseModel

from tankapi.alarm_acknowledge import router as alarm_acknowledge_router
from tankapi.alarm_history import router as alarm_history_router
from tankapi.audit import noting_requests, write_entries
from tankapi.auth import require_caller
from tankapi.claim import router as claim_router
from tankapi.config_change_history import router as config_change_history_router
from tankapi.latest import router as latest_router
from tankapi.level_config_edit import router as level_config_edit_router
from tankapi.level_history import router as level_history_router
from tankapi.limits_edit import router as limits_edit_router
from tankapi.plants import router as plants_router
from tankapi.reading_minutes import router as reading_minutes_router
from tankapi.readings import router as readings_router
from tankapi.readings_export import router as readings_export_router
from tankapi.threshold_edit import router as threshold_edit_router

DISTRIBUTION_NAME = "tankapi"
HEALTH_OK = "ok"

# Read from the installed package metadata, so pyproject.toml is the one place
# the version is written. The app must be installed (pip install -e .).
APP_VERSION = version(DISTRIBUTION_NAME)


class Health(BaseModel):
    """What GET /health returns."""

    status: str
    version: str


V1_PREFIX = "/v1"
v1 = APIRouter(
    prefix=V1_PREFIX,
    dependencies=[Depends(require_caller), Depends(noting_requests(V1_PREFIX))],
)
v1.include_router(plants_router)
v1.include_router(readings_router)
v1.include_router(readings_export_router)
v1.include_router(latest_router)
v1.include_router(level_history_router)
v1.include_router(alarm_history_router)
v1.include_router(config_change_history_router)
v1.include_router(reading_minutes_router)
v1.include_router(alarm_acknowledge_router)
v1.include_router(threshold_edit_router)
v1.include_router(level_config_edit_router)
v1.include_router(limits_edit_router)
v1.include_router(claim_router)


app = FastAPI(title="Tank-AI backend", version=APP_VERSION)
app.middleware("http")(write_entries)
app.include_router(v1)


# An operational probe for the container platform, so it sits outside the
# versioned REST API that ADR-0008 decision 7 asks for. [Confirm]
@app.get("/health")
def health() -> Health:
    """Report that the app is up, and which version is running."""
    return Health(status=HEALTH_OK, version=APP_VERSION)
