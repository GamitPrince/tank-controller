"""SQS queue consumer for Tank-AI backend (S-114).

Polls the SQS ingest queue, decodes each IoT Core message envelope, and calls
:func:`ingest_message` to store the records.  A message is deleted only after
successful ingest; a message whose ingest raises is left in the queue so the
SQS redrive policy can retry it up to MaxReceiveCount times before routing to
the dead-letter queue (ADR-0004 decision 2, ADR-0007).

IoT Core topic rule envelope format::

    {"topic": "tank/<device_id>/records", "payload": "<base64 CBOR bytes>"}

Phase 1: receive-only.  The consumer stores records; it never commands a device.
"""

from __future__ import annotations

import base64
import json
import logging
import time
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from tankapi.ingest import IngestResult, ingest_message
from tankapi.raw_archive import RawArchive, archive_from_env

logger = logging.getLogger(__name__)

# SQS long-poll wait time (seconds). Reduces empty-receive API calls.
_WAIT_TIME_SECONDS = 20
# Maximum messages per receive call.
_MAX_MESSAGES = 10
# Backoff bounds (seconds) on consecutive errors.
_BACKOFF_MIN_S = 1
_BACKOFF_MAX_S = 10


def consume_once(
    sqs_client: Any,
    queue_url: str,
    session_factory: Callable[[], Session],
    clock: Callable[[], float] | None = None,
    archive: RawArchive | None = None,
) -> int:
    """Poll SQS once, process every message, delete successful ones.

    Returns the number of messages successfully ingested this poll.
    ``clock`` is forwarded to :func:`ingest_message`; defaults to the UTC wall clock.
    ``archive`` is the raw archive each accepted message is kept in (S-124).
    """
    if clock is None:
        clock = _utc_now

    response = sqs_client.receive_message(
        QueueUrl=queue_url,
        MaxNumberOfMessages=_MAX_MESSAGES,
        WaitTimeSeconds=_WAIT_TIME_SECONDS,
    )
    messages = response.get("Messages", [])
    ingested = 0
    for msg in messages:
        receipt = msg["ReceiptHandle"]
        body = msg.get("Body", "")
        result = _process_message(session_factory, body, clock, archive)
        if result is None:
            # Decode error — do not delete; let the DLQ eventually take it.
            continue
        logger.info("ingest result: %s", result)
        sqs_client.delete_message(QueueUrl=queue_url, ReceiptHandle=receipt)
        ingested += 1
    return ingested


def run_consumer(queue_url: str, database_url: str) -> None:
    """Loop :func:`consume_once` forever with backoff on errors.

    This is the long-running entry point.  Connect with
    ``python -c "from tankapi.consumer import run_consumer; run_consumer(...)"``
    or a small launcher script.
    """
    import boto3

    engine = create_engine(database_url)
    factory = sessionmaker(bind=engine)
    sqs = boto3.client("sqs", region_name="ap-southeast-2")
    archive = archive_from_env(lambda region: boto3.client("s3", region_name=region))
    consecutive_errors = 0
    logger.info("consumer started on %s", queue_url)
    while True:
        try:
            consume_once(sqs, queue_url, factory, archive=archive)
            consecutive_errors = 0
        except Exception:
            consecutive_errors += 1
            delay = min(_BACKOFF_MIN_S * consecutive_errors, _BACKOFF_MAX_S)
            logger.exception(
                "consume_once failed (error #%d), retrying in %ds", consecutive_errors, delay
            )
            time.sleep(delay)


def _process_message(
    session_factory: Callable[[], Session],
    body: str,
    clock: Callable[[], float],
    archive: RawArchive | None = None,
) -> IngestResult | None:
    """Decode the IoT Core envelope and ingest.  Returns None on a decode error."""
    try:
        envelope = json.loads(body)
        topic: str = envelope["topic"]
        payload: bytes = base64.b64decode(envelope["payload"])
    except (json.JSONDecodeError, KeyError, ValueError) as exc:
        logger.error("malformed SQS message body: %s", exc)
        return None

    with session_factory() as session:
        return ingest_message(session, topic, payload, clock, archive)


def _utc_now() -> float:
    return datetime.now(timezone.utc).timestamp()
