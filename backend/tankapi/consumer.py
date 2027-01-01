"""The queue consumer: each device message from the SQS queue to the database (S-114, S-191).

The topic rule of AWS IoT Core puts each message in the queue as JSON::

    {"topic": "tank/<device_id>/records", "payload": "<base64 CBOR bytes>"}

- **Each message succeeds or fails alone.** It is deleted only once it is stored, or once a
  refused one is kept in the raw archive under ``refused/``: the device already has its
  confirmation and will not send it again. A message that fails stays in the queue, comes back
  after its visibility timeout, and ends in the dead-letter queue after a few tries.
- **While the database is away nothing is fetched,** so good messages do not use up their tries.
- **SIGTERM ends it cleanly** (S-198): it finishes the batch in hand, deletes those messages and
  fetches no more.

SQS can deliver a message twice, and never promises an order. Both are normal: a stored record
is skipped (S-070).

It runs as ``python -m tankapi.consumer``, with the settings named in ``env.example``.

Phase 1: receive-only. The consumer stores records; it never commands a device.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import signal
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

import boto3
from botocore.config import Config
from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from tankapi.ingest import Refused, ingest_message
from tankapi.liveness import server_now
from tankapi.raw_archive import ENV_BUCKET, ENV_DIR, RawArchive, archive_from_env, refused_key
from tankapi.session import DATABASE_URL_VARIABLE, make_engine

logger = logging.getLogger(__name__)

ENV_QUEUE_URL = "TANKAPI_SQS_QUEUE_URL"
ENV_REGION = "TANKAPI_SQS_REGION"

# How long SQS waits for a message (seconds), which saves calls. A stop signal does not cut it
# short: SQS could still hand messages to the abandoned call, and they would be away for 5 minutes.
_WAIT_TIME_SECONDS = 5
# Maximum messages per receive call.
_MAX_MESSAGES = 10
# Backoff bounds (seconds) on consecutive errors.
_BACKOFF_MIN_S = 1
_BACKOFF_MAX_S = 10
_BACKOFF_STEP_S = 1
# While S3 does not answer, a batch still has to end within the queue's visibility timeout of
# 5 minutes, or its messages are handed out twice.
_S3_LIMITS = Config(connect_timeout=5, read_timeout=5, retries={"total_max_attempts": 2})

SessionFactory = Callable[[], Session]
Clock = Callable[[], float]


@dataclass(frozen=True)
class Polled:
    """One poll: how many messages were dealt with and deleted, and how many stay queued."""

    handled: int
    failed: int


class Stop:
    """Remembers SIGTERM. The container's first process only gets a signal it listens to."""

    requested = False

    def listen(self) -> None:
        signal.signal(signal.SIGTERM, self._request)

    def _request(self, *_: object) -> None:
        # Nothing else: this runs between any two steps of the batch in hand.
        self.requested = True


def consume_once(
    sqs_client: Any,
    queue_url: str,
    session_factory: SessionFactory,
    archive: RawArchive,
    clock: Clock = server_now,
) -> Polled:
    """Poll SQS once and deal with every message on its own.

    Raises when the database does not answer, before anything is fetched or as soon as a
    message fails because of it. The rest of that batch then comes back by itself.
    """
    _check_database(session_factory)
    response = sqs_client.receive_message(
        QueueUrl=queue_url,
        MaxNumberOfMessages=_MAX_MESSAGES,
        WaitTimeSeconds=_WAIT_TIME_SECONDS,
    )
    handled = failed = 0
    for message in response.get("Messages", []):
        try:
            _process_message(session_factory, message["Body"], archive, clock)
            sqs_client.delete_message(QueueUrl=queue_url, ReceiptHandle=message["ReceiptHandle"])
            handled += 1
        except Exception:
            logger.exception("message %s failed and stays in the queue", message.get("MessageId"))
            failed += 1
            _check_database(session_factory)
    return Polled(handled, failed)


def run_consumer(
    sqs_client: Any,
    queue_url: str,
    session_factory: SessionFactory,
    archive: RawArchive,
    stop: Stop,
) -> None:
    """Loop :func:`consume_once` until a stop is asked for, more slowly while nothing works."""
    failures = 0
    logger.info("consumer started on %s", queue_url)
    while not stop.requested:
        try:
            polled = consume_once(sqs_client, queue_url, session_factory, archive)
            working = polled.handled > 0 or polled.failed == 0
        except Exception:
            logger.exception("the queue or the database does not answer")
            working = False
        failures = 0 if working else failures + 1
        if failures:
            delay = min(_BACKOFF_MIN_S * failures, _BACKOFF_MAX_S)
            logger.warning("poll %d in a row failed, next one in %d s", failures, delay)
            _pause(delay, stop)
    logger.info("consumer stopped: a stop was asked for, and nothing is in hand")


def _pause(seconds: int, stop: Stop) -> None:
    for _ in range(0, seconds, _BACKOFF_STEP_S):
        if stop.requested:
            return
        time.sleep(_BACKOFF_STEP_S)


def _process_message(
    session_factory: SessionFactory, body: str, archive: RawArchive, clock: Clock
) -> None:
    """Store one message, or keep it as refused. Raises when it is neither."""
    envelope = json.loads(body)
    topic: str = envelope["topic"]
    payload = base64.b64decode(envelope["payload"], validate=True)
    with session_factory() as session:
        result = ingest_message(session, topic, payload, clock, archive)
    if isinstance(result, Refused):
        archive.put(refused_key(result.device_id, payload, clock()), payload)
    logger.info("ingest result: %s", result)


def _check_database(session_factory: SessionFactory) -> None:
    with session_factory() as session:
        session.execute(text("SELECT 1"))


def main(environ: Mapping[str, str] = os.environ) -> None:
    """Run the consumer with the environment's settings; none has a default."""
    logging.basicConfig(level=logging.INFO)
    missing = [
        name for name in (ENV_QUEUE_URL, ENV_REGION, DATABASE_URL_VARIABLE) if not environ.get(name)
    ]
    if not (environ.get(ENV_BUCKET) or environ.get(ENV_DIR)):
        # Without it the original messages would be lost and nothing ever trimmed (S-186).
        missing.append(f"{ENV_BUCKET} or {ENV_DIR}")
    if missing:
        raise SystemExit(f"the consumer cannot start, not set: {', '.join(missing)}")
    stop = Stop()
    stop.listen()
    region = environ[ENV_REGION]
    archive = archive_from_env(
        lambda own: boto3.client("s3", region_name=own or region, config=_S3_LIMITS), environ
    )
    sqs_client = boto3.client("sqs", region_name=region)
    factory = sessionmaker(bind=make_engine(environ[DATABASE_URL_VARIABLE], connections=1))
    run_consumer(sqs_client, environ[ENV_QUEUE_URL], factory, archive, stop)


if __name__ == "__main__":  # pragma: no cover
    main()
