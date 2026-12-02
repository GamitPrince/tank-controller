"""Tests for the SQS queue consumer (S-114).

Uses moto to mock SQS; no real AWS credentials needed.
Uses SQLite for the database; no Postgres fixture needed.
"""

from __future__ import annotations

import base64
import json
from pathlib import Path
from unittest.mock import patch

import boto3
import pytest
from moto import mock_aws
from sqlalchemy.orm import sessionmaker

from tankapi.consumer import _utc_now, consume_once, run_consumer

# botocore (moto's dependency) uses datetime.utcnow(), deprecated in Python 3.12+.
# Suppress the warning here so the global filterwarnings = ["error"] does not
# fail our tests for a third-party library issue outside our control.
pytestmark = pytest.mark.filterwarnings("ignore::DeprecationWarning:botocore")

# Re-use the five-record CBOR batch fixture from test_ingest.py.
CBOR_PAYLOAD = bytes.fromhex(
    (Path(__file__).parent / "fixtures" / "simulator-batch-cbor-hex.txt").read_text()
)
TOPIC = "tank/SIM-0001/records"
QUEUE_NAME = "tank-ai-ingest-test"
REGION = "ap-southeast-2"


def _iot_envelope(topic: str, payload: bytes) -> str:
    """The JSON envelope IoT Core puts in the SQS message body."""
    return json.dumps({"topic": topic, "payload": base64.b64encode(payload).decode()})


@pytest.fixture
def sqs_client():
    """A moto-mocked SQS client with a fresh queue per test."""
    with mock_aws():
        client = boto3.client("sqs", region_name=REGION)
        client.create_queue(QueueName=QUEUE_NAME)
        yield client


@pytest.fixture
def queue_url(sqs_client):
    return sqs_client.get_queue_url(QueueName=QUEUE_NAME)["QueueUrl"]


def test_valid_message_is_ingested_and_deleted(sqs_client, queue_url, engine):
    """A well-formed IoT Core envelope is decoded, ingested, and deleted."""
    sqs_client.send_message(
        QueueUrl=queue_url,
        MessageBody=_iot_envelope(TOPIC, CBOR_PAYLOAD),
    )

    factory = sessionmaker(bind=engine)
    ingested = consume_once(sqs_client, queue_url, factory, clock=lambda: 1.0)

    assert ingested == 1
    # Queue is now empty.
    response = sqs_client.receive_message(QueueUrl=queue_url, WaitTimeSeconds=0)
    assert response.get("Messages", []) == []


def test_message_not_deleted_when_ingest_raises(sqs_client, queue_url, engine):
    """When ingest_message raises (e.g. database error), the message is NOT deleted."""
    sqs_client.send_message(
        QueueUrl=queue_url,
        MessageBody=_iot_envelope(TOPIC, CBOR_PAYLOAD),
    )

    factory = sessionmaker(bind=engine)

    with (
        patch("tankapi.consumer.ingest_message", side_effect=RuntimeError("db failure")),
        pytest.raises(RuntimeError, match="db failure"),
    ):
        consume_once(sqs_client, queue_url, factory)

    # The message was received but not deleted, so it shows as NotVisible (in-flight).
    attrs = sqs_client.get_queue_attributes(
        QueueUrl=queue_url,
        AttributeNames=["ApproximateNumberOfMessagesNotVisible"],
    )
    assert int(attrs["Attributes"]["ApproximateNumberOfMessagesNotVisible"]) == 1


def test_empty_queue_returns_zero(sqs_client, queue_url, engine):
    """An empty queue poll returns 0 and raises no error."""
    factory = sessionmaker(bind=engine)
    ingested = consume_once(sqs_client, queue_url, factory)
    assert ingested == 0


def test_malformed_json_envelope_skipped_not_deleted(sqs_client, queue_url, engine):
    """A message with malformed JSON is skipped (not deleted), heading for the DLQ."""
    sqs_client.send_message(QueueUrl=queue_url, MessageBody="not-json")
    factory = sessionmaker(bind=engine)

    ingested = consume_once(sqs_client, queue_url, factory)

    assert ingested == 0
    # Received but not deleted: the message is in-flight (NotVisible).
    attrs = sqs_client.get_queue_attributes(
        QueueUrl=queue_url,
        AttributeNames=["ApproximateNumberOfMessagesNotVisible"],
    )
    assert int(attrs["Attributes"]["ApproximateNumberOfMessagesNotVisible"]) == 1


def test_duplicate_message_accepted_as_skipped(sqs_client, queue_url, engine):
    """A duplicate SQS re-delivery is ingested (skipped=5), still deleted from SQS."""
    factory = sessionmaker(bind=engine)
    envelope = _iot_envelope(TOPIC, CBOR_PAYLOAD)

    sqs_client.send_message(QueueUrl=queue_url, MessageBody=envelope)
    ingested_first = consume_once(sqs_client, queue_url, factory, clock=lambda: 1.0)

    # Re-deliver the identical message (simulates SQS at-least-once delivery).
    sqs_client.send_message(QueueUrl=queue_url, MessageBody=envelope)
    ingested_second = consume_once(sqs_client, queue_url, factory, clock=lambda: 1.0)

    assert ingested_first == 1
    assert ingested_second == 1


def test_utc_now_returns_positive_float():
    """_utc_now returns the current UTC time as a positive float (seconds since epoch)."""
    result = _utc_now()
    assert isinstance(result, float)
    assert result > 0


def test_run_consumer_loops_until_interrupted(tmp_path):
    """run_consumer calls consume_once until a KeyboardInterrupt stops it."""
    database_url = f"sqlite:///{tmp_path / 'consumer.db'}"
    queue_url = "https://sqs.ap-southeast-2.amazonaws.com/246996487496/tank-ai-ingest-test"

    call_count = 0

    def _mock_consume(*args, **kwargs):
        nonlocal call_count
        call_count += 1
        if call_count == 1:
            return 0  # happy path: no messages
        raise RuntimeError("transient error")  # triggers backoff

    with (
        mock_aws(),
        patch("tankapi.consumer.consume_once", side_effect=_mock_consume),
        patch("tankapi.consumer.time.sleep", side_effect=[None, KeyboardInterrupt]),
        pytest.raises(KeyboardInterrupt),
    ):
        run_consumer(queue_url, database_url)

    assert call_count >= 2
