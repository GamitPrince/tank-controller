"""The consumer as a process of its own, for the test of a real stop signal (S-198).

``python consumer_process.py <folder>`` runs its ``main`` against a mocked queue with 12 messages
and an SQLite file. It prints a line once it has a message in hand, and the result at the end.
"""

import os
import sys
import time
from pathlib import Path

import boto3
from moto import mock_aws
from sqlalchemy import create_engine
from test_consumer import REGION, envelope, message, stored_scans, waiting

from tankapi import consumer
from tankapi.db import Base
from tankapi.ingest import ingest_message

MESSAGES = 12
SCANS_PER_MESSAGE = 5


def slow_ingest(*args: object) -> object:
    """Takes a moment for each message, so the signal comes in the middle of the batch."""
    if not in_hand:
        in_hand.append(True)
        print("in hand", flush=True)
    time.sleep(0.2)
    return ingest_message(*args)


def run(folder: Path) -> None:
    os.environ |= {"AWS_ACCESS_KEY_ID": "testing", "AWS_SECRET_ACCESS_KEY": "testing"}
    url = f"sqlite:///{folder / 'tankapi.db'}"
    engine = create_engine(url)
    Base.metadata.create_all(engine)
    with mock_aws():
        sqs = boto3.client("sqs", region_name=REGION)
        queue = sqs.create_queue(QueueName="ingest")["QueueUrl"]
        for number in range(MESSAGES):
            sqs.send_message(QueueUrl=queue, MessageBody=envelope(message(number)))
        consumer.ingest_message = slow_ingest
        consumer.main(
            {
                "TANKAPI_SQS_QUEUE_URL": queue,
                "TANKAPI_SQS_REGION": REGION,
                "TANKAPI_DATABASE_URL": url,
                "TANKAPI_RAW_ARCHIVE_DIR": str(folder / "archive"),
            }
        )
        stored = stored_scans(engine) // SCANS_PER_MESSAGE
        print(f"{stored} messages stored, {waiting(sqs, queue)} waiting", flush=True)


if __name__ == "__main__":
    in_hand: list[bool] = []
    run(Path(sys.argv[1]))
