"""Tests for the SQS queue consumer (S-114, S-191). moto mocks SQS and S3: no AWS call is made."""

import base64
import json
import re
import signal
import subprocess
import sys
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import boto3
import cbor2
import pytest
from moto import mock_aws
from sqlalchemy import Engine, create_engine, func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from tankapi.consumer import Polled, Stop, consume_once, main, run_consumer
from tankapi.db import ScanRow
from tankapi.raw_archive import FileArchive, S3Archive, refused_key

# botocore (moto's dependency) uses datetime.utcnow(), deprecated in Python 3.12+.
# Suppress the warning here so the global filterwarnings = ["error"] does not
# fail our tests for a third-party library issue outside our control.
pytestmark = [
    pytest.mark.filterwarnings("ignore::DeprecationWarning:botocore"),
    pytest.mark.postgres,
]

BACKEND = Path(__file__).parents[1]
# The S-067 fixture: five simulator scans from device SIM-0001.
FIXTURES = Path(__file__).parent / "fixtures"
PAYLOAD = bytes.fromhex((FIXTURES / "simulator-batch-cbor-hex.txt").read_text())
TOPIC = "tank/SIM-0001/records"
REGION = "ap-south-1"
RECEIVED_S = 1_764_806_400.0  # 2025-12-04 00:00:00 UTC
MAX_TRIES = 5


def envelope(payload: bytes, topic: str = TOPIC) -> str:
    """The JSON envelope the topic rule of IoT Core puts in the queue."""
    return json.dumps({"topic": topic, "payload": base64.b64encode(payload).decode()})


def message(number: int) -> bytes:
    """The fixture as the device's message ``number``, with five scans of its own."""
    batch = cbor2.loads(PAYLOAD)
    for record in batch:
        record["seq"] += 5 * number
    return cbor2.dumps(batch)


@pytest.fixture
def aws(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
        monkeypatch.setenv(name, "testing")
    with mock_aws():
        yield


@pytest.fixture
def sqs(aws: None) -> Any:
    return boto3.client("sqs", region_name=REGION)


@pytest.fixture
def dead_letters(sqs: Any) -> str:
    return sqs.create_queue(QueueName="dead-letters")["QueueUrl"]


@pytest.fixture
def queue(sqs: Any, dead_letters: str) -> str:
    """A queue whose failed messages come back at once, up to MAX_TRIES times."""
    names = ["QueueArn"]
    arn = sqs.get_queue_attributes(QueueUrl=dead_letters, AttributeNames=names)["Attributes"]
    redrive = {"deadLetterTargetArn": arn["QueueArn"], "maxReceiveCount": MAX_TRIES}
    attributes = {"VisibilityTimeout": "0", "RedrivePolicy": json.dumps(redrive)}
    return sqs.create_queue(QueueName="ingest", Attributes=attributes)["QueueUrl"]


@pytest.fixture
def poll(sqs: Any, queue: str, engine: Engine, tmp_path: Path) -> Callable[..., Polled]:
    def once(factory: Any = None, archive: Any = None) -> Polled:
        archive = archive or FileArchive(tmp_path / "archive")
        factory = factory or sessionmaker(bind=engine)
        with patch("tankapi.consumer._WAIT_TIME_SECONDS", 0):
            return consume_once(sqs, queue, factory, archive, lambda: RECEIVED_S)

    return once


def waiting(sqs: Any, queue: str) -> int:
    name = "ApproximateNumberOfMessages"
    attributes = sqs.get_queue_attributes(QueueUrl=queue, AttributeNames=[name])["Attributes"]
    return int(attributes[name])


def stored_scans(engine: Engine) -> int:
    with Session(engine) as session:
        return session.scalar(select(func.count()).select_from(ScanRow))


def no_database() -> Session:
    raise OperationalError("SELECT 1", {}, Exception("connection refused"))


def test_a_message_is_archived_stored_and_deleted(
    sqs: Any, queue: str, engine: Engine, poll: Any, tmp_path: Path
) -> None:
    sqs.send_message(QueueUrl=queue, MessageBody=envelope(PAYLOAD))

    assert poll() == Polled(handled=1, failed=0)
    assert (stored_scans(engine), waiting(sqs, queue)) == (5, 0)
    [kept] = (tmp_path / "archive" / "raw").rglob("*.cbor")
    assert kept.read_bytes() == PAYLOAD


def test_what_the_topic_rule_writes_is_stored(
    sqs: Any, queue: str, engine: Engine, poll: Any
) -> None:
    """S-193: Terraform's test compares the rule itself with the same example."""
    example = json.loads((FIXTURES / "topic-rule-message.json").read_text())
    rule = BACKEND.parent / "infrastructure" / "terraform" / "iot.tf"
    assert f'"{example["sql"]}"' in rule.read_text(encoding="utf-8")
    assert re.findall(r"AS (\w+)", example["sql"]) == list(example["body"])

    sqs.send_message(QueueUrl=queue, MessageBody=json.dumps(example["body"]))
    assert poll() == Polled(handled=1, failed=0)
    assert stored_scans(engine) == 5


def test_an_empty_queue_is_no_failure(poll: Any) -> None:
    assert poll() == Polled(handled=0, failed=0)


def test_the_same_message_twice_is_stored_once(
    sqs: Any, queue: str, engine: Engine, poll: Any
) -> None:
    for _ in range(2):
        sqs.send_message(QueueUrl=queue, MessageBody=envelope(PAYLOAD))

    assert poll() == Polled(handled=2, failed=0)
    assert (stored_scans(engine), waiting(sqs, queue)) == (5, 0)


@pytest.mark.parametrize("bad", ["not json", "[]", "{}", '{"topic": "t", "payload": "%"}'])
def test_one_bad_message_leaves_its_nine_neighbours_alone(
    sqs: Any, queue: str, dead_letters: str, engine: Engine, poll: Any, bad: str
) -> None:
    for number in range(10):
        body = bad if number == 4 else envelope(message(number))
        sqs.send_message(QueueUrl=queue, MessageBody=body)

    assert poll() == Polled(handled=9, failed=1)
    assert (stored_scans(engine), waiting(sqs, queue)) == (45, 1)
    for _ in range(MAX_TRIES):
        poll()
    [dead] = sqs.receive_message(QueueUrl=dead_letters)["Messages"]
    assert (dead["Body"], waiting(sqs, queue)) == (bad, 0)


def test_a_failure_while_storing_leaves_the_others_alone(
    sqs: Any, queue: str, engine: Engine, poll: Any
) -> None:
    for number in range(3):
        sqs.send_message(QueueUrl=queue, MessageBody=envelope(message(number)))
    from tankapi.ingest import store_message

    results = iter([None, RuntimeError("one row does not fit"), None])

    def store(*args: Any, **options: Any) -> Any:
        if error := next(results):
            raise error
        return store_message(*args, **options)

    with patch("tankapi.ingest.store_message", side_effect=store):
        assert poll() == Polled(handled=2, failed=1)
    assert (stored_scans(engine), waiting(sqs, queue)) == (10, 1)
    assert poll() == Polled(handled=1, failed=0)
    assert stored_scans(engine) == 15


def test_a_message_that_cannot_be_deleted_is_stored_once(
    sqs: Any, queue: str, engine: Engine, poll: Any
) -> None:
    sqs.send_message(QueueUrl=queue, MessageBody=envelope(PAYLOAD))
    with patch.object(sqs, "delete_message", side_effect=OSError("no network")):
        assert poll() == Polled(handled=0, failed=1)

    assert poll() == Polled(handled=1, failed=0)
    assert stored_scans(engine) == 5


def test_nothing_is_fetched_while_the_database_is_away(
    sqs: Any, queue: str, dead_letters: str, engine: Engine, poll: Any
) -> None:
    sqs.send_message(QueueUrl=queue, MessageBody=envelope(PAYLOAD))
    for _ in range(MAX_TRIES + 1):
        with pytest.raises(OperationalError):
            poll(factory=no_database)

    assert poll() == Polled(handled=1, failed=0)
    assert (stored_scans(engine), waiting(sqs, dead_letters)) == (5, 0)


def test_a_database_lost_half_way_stops_the_batch(
    sqs: Any, queue: str, engine: Engine, poll: Any
) -> None:
    for number in range(3):
        sqs.send_message(QueueUrl=queue, MessageBody=envelope(message(number)))
    working = sessionmaker(bind=engine)
    # The check before fetching and the first message still get a session.
    factory = MagicMock(side_effect=[working(), working(), *[OperationalError("", {}, None)] * 2])

    with pytest.raises(OperationalError):
        poll(factory=factory)
    assert factory.call_count == 4  # the third message was not tried
    assert (stored_scans(engine), waiting(sqs, queue)) == (5, 2)


def test_a_failed_archive_keeps_the_message(
    sqs: Any, queue: str, engine: Engine, poll: Any
) -> None:
    archive = MagicMock()
    archive.put.side_effect = OSError("archive unavailable")
    sqs.send_message(QueueUrl=queue, MessageBody=envelope(PAYLOAD))
    sqs.send_message(QueueUrl=queue, MessageBody=envelope(PAYLOAD, "tank/OTHER/records"))

    assert poll(archive=archive) == Polled(handled=0, failed=2)
    assert (stored_scans(engine), waiting(sqs, queue)) == (0, 2)


@pytest.mark.parametrize(
    ("device_id", "topic", "payload"),
    [
        ("OTHER", "tank/OTHER/records", PAYLOAD),
        ("SIM-0001", TOPIC, b"\xff\x00"),
        (None, "tank//records", PAYLOAD),
    ],
)
def test_a_refused_message_is_kept_byte_for_byte(
    sqs: Any, queue: str, engine: Engine, poll: Any, device_id: str, topic: str, payload: bytes
) -> None:
    s3 = boto3.client("s3", region_name=REGION)
    s3.create_bucket(Bucket="raw-bucket", CreateBucketConfiguration={"LocationConstraint": REGION})
    sqs.send_message(QueueUrl=queue, MessageBody=envelope(payload, topic))

    assert poll(archive=S3Archive(s3, "raw-bucket")) == Polled(handled=1, failed=0)
    assert (stored_scans(engine), waiting(sqs, queue)) == (0, 0)
    [kept] = s3.list_objects_v2(Bucket="raw-bucket")["Contents"]
    assert kept["Key"] == refused_key(device_id, payload, RECEIVED_S)
    assert s3.get_object(Bucket="raw-bucket", Key=kept["Key"])["Body"].read() == payload


def test_the_loop_slows_down_while_nothing_works() -> None:
    failing = [Polled(0, 2), RuntimeError("queue away")] * 6
    polls = [Polled(0, 0), *failing, Polled(1, 9), Polled(0, 1), KeyboardInterrupt]
    with (
        patch("tankapi.consumer.consume_once", side_effect=polls),
        patch("tankapi.consumer._pause") as pause,
        pytest.raises(KeyboardInterrupt),
    ):
        run_consumer(MagicMock(), "queue", MagicMock(), MagicMock(), Stop())

    # A poll that dealt with at least one message is no reason to wait.
    waits = [call.args[0] for call in pause.call_args_list]
    assert waits == [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10, 1]


@pytest.fixture
def stop() -> Iterator[Stop]:
    before = signal.getsignal(signal.SIGTERM)
    stop = Stop()
    stop.listen()
    yield stop
    signal.signal(signal.SIGTERM, before)


def test_a_stop_signal_lets_the_batch_in_hand_finish(
    sqs: Any, queue: str, engine: Engine, tmp_path: Path, stop: Stop
) -> None:
    for number in range(12):
        sqs.send_message(QueueUrl=queue, MessageBody=envelope(message(number)))

    class StoppedInTheFirst(FileArchive):
        def put(self, key: str, payload: bytes) -> None:
            if not stop.requested:
                signal.raise_signal(signal.SIGTERM)
            super().put(key, payload)

    archive = StoppedInTheFirst(tmp_path / "archive")
    run_consumer(sqs, queue, sessionmaker(bind=engine), archive, stop)
    # One batch is ten messages; the other two are for the next consumer.
    assert (stored_scans(engine), waiting(sqs, queue)) == (50, 2)


def test_a_stop_signal_ends_the_pause_after_failures(stop: Stop) -> None:
    def stopped(_: int) -> None:
        if sleep.call_count == 5:
            signal.raise_signal(signal.SIGTERM)

    with (
        patch("tankapi.consumer.consume_once", side_effect=[RuntimeError("queue away")] * 9),
        patch("tankapi.consumer.time.sleep") as sleep,
    ):
        sleep.side_effect = stopped
        run_consumer(MagicMock(), "queue", MagicMock(), MagicMock(), stop)
    # Pauses of 1, 2 and 3 s, the last one cut short after 2.
    assert sleep.call_count == 5


@pytest.mark.skipif(sys.platform == "win32", reason="Windows has no SIGTERM between processes")
def test_a_real_stop_signal_ends_the_process_after_its_batch(tmp_path: Path) -> None:
    """CI runs it on Ubuntu. Without a listener the signal would end the process at once."""
    process = subprocess.Popen(
        [sys.executable, Path(__file__).parent / "consumer_process.py", tmp_path],
        stdout=subprocess.PIPE,
        text=True,
    )
    assert process.stdout.readline() == "in hand\n"
    sent = time.monotonic()
    process.send_signal(signal.SIGTERM)
    output, _ = process.communicate(timeout=30)
    assert (process.returncode, output) == (0, "10 messages stored, 2 waiting\n")
    assert time.monotonic() - sent < 15


SETTINGS = {
    "TANKAPI_SQS_QUEUE_URL": f"https://sqs.{REGION}.amazonaws.com/123456789012/ingest",
    "TANKAPI_SQS_REGION": REGION,
    "TANKAPI_DATABASE_URL": "postgresql+psycopg://nobody@localhost:1/none",
    "TANKAPI_RAW_ARCHIVE_S3_BUCKET": "raw-bucket",
}


@pytest.mark.parametrize("name", SETTINGS)
def test_it_does_not_start_without_every_setting(name: str) -> None:
    with (
        patch("tankapi.consumer.run_consumer") as run,
        pytest.raises(SystemExit, match=f"not set: {name}"),
    ):
        main({key: value for key, value in SETTINGS.items() if key != name})
    run.assert_not_called()


def test_it_starts_with_the_regions_it_is_given(aws: None, stop: Stop) -> None:
    with patch("tankapi.consumer.run_consumer") as run:
        main(SETTINGS)
        main(SETTINGS | {"TANKAPI_RAW_ARCHIVE_S3_REGION": "eu-west-1"})

    regions = [
        (sqs.meta.region_name, archive.s3_client.meta.region_name)
        for sqs, _, _, archive, _ in (call.args for call in run.call_args_list)
    ]
    assert regions == [(REGION, REGION), (REGION, "eu-west-1")]


def test_an_error_does_not_quote_plant_data(aws: None, database_url: str, stop: Stop) -> None:
    with patch("tankapi.consumer.run_consumer") as run:
        main(SETTINGS | {"TANKAPI_DATABASE_URL": database_url})
    factory = run.call_args.args[2]
    with factory() as session, pytest.raises(Exception, match="hidden") as caught:
        session.execute(select(ScanRow).where(ScanRow.device_id == "SECRET-1"))
    session.get_bind().dispose()
    assert "SECRET-1" not in str(caught.value)


def test_the_production_image_has_the_tested_database_driver() -> None:
    def driver(name: str) -> str:
        pins = re.findall(r"^psycopg.*$", (BACKEND / name).read_text(), re.MULTILINE)
        assert len(pins) == 1
        return pins[0]

    assert driver("requirements.txt") == driver("requirements-dev.txt")
    create_engine(SETTINGS["TANKAPI_DATABASE_URL"]).dispose()


def test_no_region_is_fixed_in_the_code() -> None:
    for source in (BACKEND / "tankapi").glob("*.py"):
        assert not re.search(r"[a-z]{2}-(south|north|east|west|central)", source.read_text())
