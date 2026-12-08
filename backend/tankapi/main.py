"""The FastAPI application.

Phase 1 is read-only: the backend receives and serves plant data and never
sends a command to a device. It serves the health probe (S-066) and, under
the ``/v1`` prefix, the read-only readings query (S-072) and latest values
with their liveness (S-084), a tank's alarm history (S-091) and its settings
change log (S-108), and the
writes a person makes, cloud records only: acknowledging an alarm (S-093) and
setting a tank's alarm thresholds (S-102) and level configuration (S-103),
never sent to a device.
Every ``/v1`` route sits on one router that checks the caller's token first
(S-075) and records every service caller's request in the audit trail (S-080);
``/health`` stays open.

The daily audit copy scheduler (S-117) starts on application startup and runs
at a configurable UTC hour each day, copying all audit entries to S3 as JSONL.
"""

import logging
import os
from contextlib import asynccontextmanager
from importlib.metadata import version

import boto3
from fastapi import APIRouter, Depends, FastAPI
from pydantic import BaseModel

from tankapi.alarm_acknowledge import router as alarm_acknowledge_router
from tankapi.alarm_history import router as alarm_history_router
from tankapi.audit import noting_requests, write_entries
from tankapi.audit_copy import start_audit_copy_scheduler
from tankapi.auth import require_caller
from tankapi.claim import router as claim_router
from tankapi.config_change_history import router as config_change_history_router
from tankapi.latest import router as latest_router
from tankapi.level_config_edit import router as level_config_edit_router
from tankapi.limits_edit import router as limits_edit_router
from tankapi.reading_minutes import router as reading_minutes_router
from tankapi.readings import router as readings_router
from tankapi.session import get_engine
from tankapi.threshold_edit import router as threshold_edit_router

log = logging.getLogger(__name__)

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
v1.include_router(readings_router)
v1.include_router(latest_router)
v1.include_router(alarm_history_router)
v1.include_router(config_change_history_router)
v1.include_router(reading_minutes_router)
v1.include_router(alarm_acknowledge_router)
v1.include_router(threshold_edit_router)
v1.include_router(level_config_edit_router)
v1.include_router(limits_edit_router)
v1.include_router(claim_router)


@asynccontextmanager
async def lifespan(app: FastAPI):  # noqa: ARG001
    """Start the audit copy scheduler on startup; shut it down on shutdown."""
    scheduler = None
    try:
        enabled = os.environ.get("TANKAPI_AUDIT_COPY_ENABLED", "").lower() == "true"
        if enabled:
            bucket = os.environ.get("TANKAPI_AUDIT_COPY_S3_BUCKET")
            region = os.environ.get("TANKAPI_AUDIT_COPY_S3_REGION", "ap-southeast-2")
            schedule_hour = int(os.environ.get("TANKAPI_AUDIT_COPY_SCHEDULE_HOUR", "2"))
            if not bucket:
                log.warning("TANKAPI_AUDIT_COPY_ENABLED but bucket not set; skipping")
            else:
                try:
                    engine = get_engine()
                    s3_client = boto3.client("s3", region_name=region)
                    scheduler = start_audit_copy_scheduler(engine, s3_client, bucket, schedule_hour)
                    log.info(
                        "Audit copy scheduler started: %s daily at %02d:00 UTC", bucket, schedule_hour
                    )
                except Exception as e:
                    log.error("Failed to start audit copy scheduler: %s", e)
    except Exception as e:
        log.error("Error during app startup: %s", e)

    yield

    if scheduler:
        try:
            scheduler.shutdown()
            log.info("Audit copy scheduler shut down")
        except Exception as e:
            log.error("Error shutting down audit copy scheduler: %s", e)


app = FastAPI(title="Tank-AI backend", version=APP_VERSION, lifespan=lifespan)
app.middleware("http")(write_entries)
app.include_router(v1)


# An operational probe for the container platform, so it sits outside the
# versioned REST API that ADR-0008 decision 7 asks for. [Confirm]
@app.get("/health")
def health() -> Health:
    """Report that the app is up, and which version is running."""
    return Health(status=HEALTH_OK, version=APP_VERSION)
