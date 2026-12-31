"""Ingesting one MQTT message (S-071).

:func:`ingest_message` is what a future queue consumer calls for each message a
device published on ``tank/{device_id}/records`` (ADR-0004 decision 7 and
amendment 4). It checks the topic, decodes the payload (S-067), checks that
every record came from the topic's device, and stores the records (S-070).

A message is either accepted, with how many records were stored and how many
were already stored, or refused, with a reason. A refused message writes
nothing, and the refusal is logged with the device ID, the reason and the
payload size, never the payload itself. Refusing is permanent: the same bytes
would be refused again, so a refusal is a result, not an exception. A database
failure is raised instead, so the caller can deliver the message again.

Each device publishes only to its own topic (ADR-0005), so a record whose
``dev`` is not the topic's device refuses the whole message: no record is ever
stored under a device it did not come from.

A scan whose time is too far ahead to be stored (after the year 9998) is kept as a scan
whose time is not known, and logged (S-189). Its readings are not lost, and neither are the
other scans of the message. The raw archive keeps the time the device sent.

The new scans' advisory alarms are recorded in the same transaction (S-090).

Phase 1: the controller is send-only, so ingest publishes nothing and answers
no device. Refused messages are not kept; a dead-letter store is a later story.
An accepted message is kept in the raw archive when one is given (S-124).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, replace
from functools import partial
from typing import TypeVar

from sqlalchemy.orm import Session

from tankapi.alarm_events import record_alarm_events
from tankapi.limits import check_plant_limit, check_tank_limit
from tankapi.liveness import get_stale_rules, server_now
from tankapi.ownership import Unowned, owner_now
from tankapi.raw_archive import RawArchive, archive_key
from tankapi.records import (
    DEVICE_ID_MAX_BYTES,
    DecodeError,
    LostScan,
    Message,
    ScanRecord,
    decode_message,
)
from tankapi.sample_time import LAST_STORABLE_UNIX_S
from tankapi.store import store_message

logger = logging.getLogger(__name__)

# `tank/{device_id}/records`: three topic levels, the device ID in the middle.
TOPIC_PREFIX = "tank"
TOPIC_SUFFIX = "records"
TOPIC_LEVELS = 3
# A refused topic is quoted in the reason; anything longer is cut, so a huge
# topic cannot flood the log.
MAX_QUOTED_TOPIC_CHARS = 100


@dataclass(frozen=True)
class Accepted:
    """The message was valid. ``stored`` records were written, ``skipped`` were already stored."""

    stored: int
    skipped: int


@dataclass(frozen=True)
class Refused:
    """The message was refused and nothing was written.

    ``device_id`` is the topic's device, or ``None`` when the topic has none.
    """

    device_id: str | None
    reason: str


IngestResult = Accepted | Refused
Timed = TypeVar("Timed", ScanRecord, LostScan)


def ingest_message(
    session: Session,
    topic: str,
    payload: bytes,
    clock: Callable[[], float] = server_now,
    archive: RawArchive | None = None,
) -> IngestResult:
    """Check, decode and store one MQTT message, and record its scans' alarms (S-090).

    The session must have no transaction open (see :func:`store_message`).
    ``clock`` is the server clock, which only spots a scan time ahead of it.
    With an ``archive``, an accepted message's bytes are kept there first (S-124).
    """
    device_id = device_from_topic(topic)
    if device_id is None:
        return _refuse(None, f"topic {_quoted(topic)} is not tank/<device id>/records", payload)
    try:
        records = decode_message(payload)
    except DecodeError as error:
        return _refuse(device_id, str(error), payload)
    foreign = _first_foreign_record(records, device_id)
    if foreign is not None:
        index, other = foreign
        reason = f"record {index}: from device {other!r}, not the topic's device"
        return _refuse(device_id, reason, payload)
    records = tuple(_storable(record) for record in records)
    owner = owner_now(session, device_id)
    if not isinstance(owner, Unowned):
        tank_ok, tank_current, tank_limit = check_tank_limit(session, owner.tank_id)
        if not tank_ok:
            reason = f"tank quota exceeded: {tank_current}/{tank_limit} records today"
            session.rollback()
            return _refuse(device_id, reason, payload)
        plant_ok, plant_current, plant_limit = check_plant_limit(session, owner.plant_id)
        if not plant_ok:
            reason = f"plant quota exceeded: {plant_current}/{plant_limit} records today"
            session.rollback()
            return _refuse(device_id, reason, payload)
    # The quota checks above may have triggered autobegin (implicit transaction).
    # Roll back the read-only state so store_message can open its own transaction.
    session.rollback()
    now_s = clock()
    key = None
    if archive is not None:
        # Archived before anything is stored: a failed write raises, nothing is
        # stored, and the queue delivers the message again (S-124).
        key = archive_key(device_id, payload, now_s)
        archive.put(key, payload)
    judge = partial(record_alarm_events, now_s=now_s, rules=get_stale_rules())
    stored = store_message(session, records, then=judge, archive_key=key)
    return Accepted(stored=stored.stored, skipped=stored.skipped)


def device_from_topic(topic: str) -> str | None:
    """The device ID of a ``tank/{device_id}/records`` topic, or ``None`` for any other topic.

    The device ID must meet the schema's ``device-id`` rule: 1 to 64 bytes of text.
    """
    if not isinstance(topic, str):
        return None
    levels = topic.split("/")
    if len(levels) != TOPIC_LEVELS or levels[0] != TOPIC_PREFIX or levels[2] != TOPIC_SUFFIX:
        return None
    device_id = levels[1]
    if not 1 <= len(device_id.encode()) <= DEVICE_ID_MAX_BYTES:
        return None
    return device_id


def _first_foreign_record(records: tuple[Message, ...], device_id: str) -> tuple[int, str] | None:
    for index, record in enumerate(records):
        if record.device_id != device_id:
            return index, record.device_id
    return None


def _storable(record: Message) -> Message:
    """The record, with each time that cannot be stored marked as not known."""
    if isinstance(record, ScanRecord):
        return _with_storable_time(record, record.device_id)
    return replace(
        record,
        first=_with_storable_time(record.first, record.device_id),
        last=_with_storable_time(record.last, record.device_id),
    )


def _with_storable_time(scan: Timed, device_id: str) -> Timed:
    if scan.unix_time_s is None or scan.unix_time_s <= LAST_STORABLE_UNIX_S:
        return scan
    logger.warning(
        "scan %s of device %r has a time after the year 9998: kept as a scan of unknown time",
        scan.sequence,
        device_id,
    )
    return replace(scan, time_known=False, unix_time_s=None)


def _refuse(device_id: str | None, reason: str, payload: bytes) -> Refused:
    size = len(payload) if isinstance(payload, bytes | bytearray) else None
    logger.warning("refused message: device %r, %s, payload %s bytes", device_id, reason, size)
    return Refused(device_id=device_id, reason=reason)


def _quoted(topic: object) -> str:
    text = repr(topic)
    if len(text) <= MAX_QUOTED_TOPIC_CHARS:
        return text
    return f"{text[:MAX_QUOTED_TOPIC_CHARS]}... ({len(text)} characters)"
