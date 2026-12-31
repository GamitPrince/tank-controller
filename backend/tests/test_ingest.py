import logging
from pathlib import Path

import cbor2
import pytest
from sqlalchemy import Engine, func, select, text
from sqlalchemy.orm import Session

from tankapi.db import GapRow, SampleRow, ScanRow, UntimedReadingRow
from tankapi.ingest import Accepted, IngestResult, Refused, device_from_topic, ingest_message
from tankapi.sample_time import LAST_STORABLE_UNIX_S, to_unix_s

pytestmark = pytest.mark.postgres

# The S-067 fixture: five simulator scans from device SIM-0001, seq 0 to 4.
PAYLOAD = bytes.fromhex(
    (Path(__file__).parent / "fixtures" / "simulator-batch-cbor-hex.txt").read_text()
)
TOPIC = "tank/SIM-0001/records"


def ingest(engine: Engine, topic: str, payload: bytes) -> IngestResult:
    with Session(engine) as session:
        return ingest_message(session, topic, payload)


def row_counts(engine: Engine) -> tuple[int, int, int, int]:
    """Scans, readings with a known time, readings without, and gaps."""
    with Session(engine) as session:
        return tuple(
            session.scalar(select(func.count()).select_from(model))
            for model in (ScanRow, SampleRow, UntimedReadingRow, GapRow)
        )


def with_device(index: int, device_id: str) -> bytes:
    """The fixture with one record's ``dev`` changed."""
    batch = cbor2.loads(PAYLOAD)
    batch[index]["dev"] = device_id
    return cbor2.dumps(batch)


def test_simulator_message_on_its_own_topic_is_stored(engine: Engine) -> None:
    assert ingest(engine, TOPIC, PAYLOAD) == Accepted(stored=5, skipped=0)
    assert row_counts(engine) == (5, 2 * 27, 3 * 27, 0)


def test_same_message_twice_skips_everything_the_second_time(engine: Engine) -> None:
    ingest(engine, TOPIC, PAYLOAD)

    assert ingest(engine, TOPIC, PAYLOAD) == Accepted(stored=0, skipped=5)
    assert row_counts(engine) == (5, 2 * 27, 3 * 27, 0)


@pytest.mark.parametrize(
    "topic",
    [
        "tank/SIM-0001",
        "tank/SIM-0001/records/extra",
        "/tank/SIM-0001/records",
        "tanks/SIM-0001/records",
        "Tank/SIM-0001/records",
        "tank/SIM-0001/record",
        "tank//records",
        "tank/" + "x" * 65 + "/records",
        "",
    ],
)
def test_wrong_topic_shape_is_refused_and_nothing_is_stored(engine: Engine, topic: str) -> None:
    result = ingest(engine, topic, PAYLOAD)

    assert isinstance(result, Refused)
    assert result.device_id is None
    assert "is not tank/<device id>/records" in result.reason
    assert row_counts(engine) == (0, 0, 0, 0)


def test_device_id_follows_the_schema_rule_in_bytes() -> None:
    # 'é' is two bytes in UTF-8: 32 of them make 64 bytes, 33 make 66.
    assert device_from_topic("tank/" + "é" * 32 + "/records") == "é" * 32
    assert device_from_topic("tank/" + "é" * 33 + "/records") is None
    assert device_from_topic(b"tank/SIM-0001/records") is None


def test_topic_of_another_device_is_refused(engine: Engine) -> None:
    result = ingest(engine, "tank/SIM-0002/records", PAYLOAD)

    assert result == Refused(
        device_id="SIM-0002", reason="record 0: from device 'SIM-0001', not the topic's device"
    )
    assert row_counts(engine) == (0, 0, 0, 0)


def test_one_foreign_record_refuses_the_whole_message(engine: Engine) -> None:
    result = ingest(engine, TOPIC, with_device(4, "SIM-0002"))

    assert isinstance(result, Refused)
    assert result.reason.startswith("record 4: from device 'SIM-0002'")
    assert row_counts(engine) == (0, 0, 0, 0)


@pytest.mark.parametrize(
    ("payload", "reason"),
    [
        (b"\xff", "message: not valid CBOR"),
        (PAYLOAD[:-1], "message: not valid CBOR"),
        (cbor2.dumps([]), "message: a batch holds 1 to 5 records, got 0"),
        (with_device(2, ""), "record 2: 'dev' must be text of 1 to 64 bytes"),
    ],
)
def test_malformed_payload_is_refused_with_the_decoder_reason(
    engine: Engine, payload: bytes, reason: str
) -> None:
    result = ingest(engine, TOPIC, payload)

    assert isinstance(result, Refused)
    assert result.device_id == "SIM-0001"
    assert result.reason.startswith(reason)
    assert row_counts(engine) == (0, 0, 0, 0)


def test_refusal_leaves_a_stored_database_unchanged(engine: Engine) -> None:
    ingest(engine, TOPIC, PAYLOAD)
    batch = cbor2.loads(PAYLOAD)
    for record in batch:
        record["seq"] += 100  # new scans, which would be stored if accepted
    batch[0]["dev"] = "SIM-0002"

    assert isinstance(ingest(engine, TOPIC, cbor2.dumps(batch)), Refused)
    assert isinstance(ingest(engine, "tank/SIM-0001/x", PAYLOAD), Refused)
    assert row_counts(engine) == (5, 2 * 27, 3 * 27, 0)


def test_refusal_is_logged_without_the_payload(
    engine: Engine, caplog: pytest.LogCaptureFixture, capsys: pytest.CaptureFixture[str]
) -> None:
    with caplog.at_level(logging.WARNING, logger="tankapi.ingest"):
        ingest(engine, "tank/SIM-0002/records", PAYLOAD)

    [entry] = caplog.records
    assert entry.levelno == logging.WARNING
    assert entry.getMessage() == (
        "refused message: device 'SIM-0002', record 0: from device 'SIM-0001', "
        f"not the topic's device, payload {len(PAYLOAD)} bytes"
    )
    assert PAYLOAD.hex() not in caplog.text
    assert repr(PAYLOAD)[:40] not in caplog.text
    assert capsys.readouterr() == ("", "")


def test_long_topic_is_cut_in_the_reason(engine: Engine) -> None:
    result = ingest(engine, "tank/" + "x" * 500, PAYLOAD)

    assert isinstance(result, Refused)
    assert len(result.reason) < 200
    assert "(507 characters)" in result.reason


def test_accepted_message_logs_no_refusal(engine: Engine, caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.WARNING, logger="tankapi.ingest"):
        ingest(engine, TOPIC, PAYLOAD)

    assert caplog.records == []


def with_time(index: int, unix_time_s: int) -> bytes:
    """The fixture with one timed record's ``t`` changed."""
    batch = cbor2.loads(PAYLOAD)
    assert batch[index]["tk"]
    batch[index]["t"] = unix_time_s
    return cbor2.dumps(batch)


# Just past the limit, past what Python and PostgreSQL hold, and too long to print.
IMPOSSIBLE = [LAST_STORABLE_UNIX_S + 1, 253_402_300_800, 2**63, 2**64 - 1, 2**20_000]


@pytest.mark.parametrize("t", IMPOSSIBLE, ids=["9999", "10000", "2**63", "2**64-1", "2**20000"])
def test_an_impossible_time_costs_no_scan(
    engine: Engine, caplog: pytest.LogCaptureFixture, t: int
) -> None:
    """S-189: before, storing the whole message failed at every delivery."""
    payload = with_time(3, t)
    with caplog.at_level(logging.WARNING, logger="tankapi.ingest"):
        assert ingest(engine, TOPIC, payload) == Accepted(stored=5, skipped=0)

    # The fixture has two timed scans; one of them now counts as untimed, with all its readings.
    assert row_counts(engine) == (5, 27, 4 * 27, 0)
    with Session(engine) as session:
        bad = session.scalars(select(ScanRow).where(ScanRow.sequence == 3)).one()
        good = session.scalars(select(ScanRow).where(ScanRow.sequence == 4)).one()
    assert (bad.time_known, bad.unix_time_s) == (False, None)
    assert (good.time_known, good.unix_time_s) == (True, cbor2.loads(PAYLOAD)[4]["t"])
    assert [entry.getMessage() for entry in caplog.records] == [
        "scan 3 of device 'SIM-0001' has a time after the year 9998: kept as a scan of unknown time"
    ]
    assert ingest(engine, TOPIC, payload) == Accepted(stored=0, skipped=5)


def test_the_last_storable_time_is_stored_and_read_back(engine: Engine) -> None:
    ingest(engine, TOPIC, with_time(3, LAST_STORABLE_UNIX_S))

    with Session(engine) as session:
        if session.get_bind().dialect.name == "postgresql":
            # The zone furthest ahead of UTC.
            session.execute(text("SET LOCAL TIME ZONE 'Pacific/Kiritimati'"))
        read = session.scalars(select(SampleRow.t).where(SampleRow.sequence == 3)).all()
    assert {to_unix_s(t) for t in read} == {LAST_STORABLE_UNIX_S}


@pytest.mark.parametrize("ends", [("last",), ("first", "last")])
def test_a_gap_with_an_impossible_time_is_kept(engine: Engine, ends: tuple[str, ...]) -> None:
    mark = {"boot": bytes(16), "seq": 7, "up": 7000, "tk": True, "t": 1_763_683_200}
    gap = {"lost": 3, "first": mark, "last": mark | {"seq": 9, "up": 9000}}
    for end in ends:
        gap[end] = gap[end] | {"t": 2**64 - 1}
    payload = cbor2.dumps([{"v": 1, "dev": "SIM-0001", "gap": gap}, cbor2.loads(PAYLOAD)[4]])

    assert ingest(engine, TOPIC, payload) == Accepted(stored=2, skipped=0)
    assert ingest(engine, TOPIC, payload) == Accepted(stored=0, skipped=2)
    with Session(engine) as session:
        row = session.scalars(select(GapRow)).one().to_record()
    for end in ("first", "last"):
        known = end not in ends
        scan = getattr(row, end)
        assert (scan.time_known, scan.unix_time_s) == (known, 1_763_683_200 if known else None)
