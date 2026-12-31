import sys
from pathlib import Path
from typing import Any

import cbor2
import pytest

from tankapi.records import (
    DecodeError,
    GapRecord,
    Quality,
    ScanRecord,
    decode_message,
)

# Five records captured from the simulator (S-067 spec, "Test plan"): time not
# known for seq 0-2 and known from seq 3, signal 2001 faulted, 1001 out of range.
SIMULATOR_BATCH = bytes.fromhex(
    (Path(__file__).parent / "fixtures" / "simulator-batch-cbor-hex.txt").read_text()
)
BOOT = bytes(range(16))


def scan(**changes: Any) -> dict[str, Any]:
    record = {"v": 1, "dev": "DEV-1", "sl": 1, "boot": BOOT, "seq": 7, "up": 5000, "tk": False}
    record["r"] = [{"id": 1001, "val": 4200, "q": 0, "age": 20}]
    record.update(changes)
    return record


def gap(**changes: Any) -> dict[str, Any]:
    first = {"boot": BOOT, "seq": 3, "up": 3000, "tk": False}
    last = {"boot": BOOT, "seq": 9, "up": 9000, "tk": True, "t": 1_763_683_209}
    return {"v": 1, "dev": "DEV-1", "gap": {"lost": 7, "first": first, "last": last, **changes}}


def reading(**fields: Any) -> dict[str, Any]:
    return scan(r=[{"id": 2001, "q": 0, "age": 0, **fields}])


def test_simulator_batch_decodes_in_order_with_its_time_fields() -> None:
    records = decode_message(SIMULATOR_BATCH)

    assert [r.sequence for r in records] == [0, 1, 2, 3, 4]
    assert all(isinstance(r, ScanRecord) and r.device_id == "SIM-0001" for r in records)
    assert [r.time_known for r in records] == [False, False, False, True, True]
    assert [r.unix_time_s is None for r in records] == [True, True, True, False, False]
    assert all(len(r.readings) == 27 for r in records)


def test_faulted_reading_keeps_no_value_and_out_of_range_keeps_the_measured_one() -> None:
    readings = {x.signal_id: x for x in decode_message(SIMULATOR_BATCH)[0].readings}

    assert readings[2001].quality is Quality.FAULT and readings[2001].value is None
    assert readings[1001].quality is Quality.OUT_OF_RANGE and readings[1001].value == 21600
    assert all(x.age_ms >= 0 for x in readings.values())


def test_gap_record_and_scan_in_one_batch() -> None:
    lost, scanned = decode_message(cbor2.dumps([gap(), scan(tk=True, t=1_763_683_210)]))

    assert isinstance(lost, GapRecord) and lost.lost == 7 and lost.device_id == "DEV-1"
    assert (lost.first.sequence, lost.first.unix_time_s) == (3, None)
    assert (lost.last.sequence, lost.last.unix_time_s) == (9, 1_763_683_209)
    assert scanned.unix_time_s == 1_763_683_210
    assert scanned.readings[0].value == 4200


def test_bool_value_and_bytearray_payload() -> None:
    (record,) = decode_message(bytearray(cbor2.dumps([reading(val=True)])))

    assert record.readings[0].value is True


@pytest.mark.parametrize(
    ("payload", "reason"),
    [
        (b"\x85\x01", "not valid CBOR"),
        (b"", "not valid CBOR"),
        (cbor2.dumps([scan()]) + b"\x00", "1 bytes follow the CBOR item"),
        (cbor2.dumps(scan()), "expected a batch array, got dict"),
        (cbor2.dumps([]), "1 to 5 records, got 0"),
        (cbor2.dumps([scan()] * 6), "1 to 5 records, got 6"),
    ],
)
def test_malformed_message_is_refused(payload: bytes, reason: str) -> None:
    with pytest.raises(DecodeError, match=reason) as caught:
        decode_message(payload)

    assert caught.value.record_index is None


def test_long_text_that_is_cut_off_is_refused() -> None:
    promised = 65537
    payload = b"\x7a" + promised.to_bytes(4, "big") + b"A" * (promised - 1)

    with pytest.raises(DecodeError, match="not valid CBOR"):
        decode_message(payload)


def test_map_keys_with_the_same_hash_are_refused() -> None:
    colliding = {factor * sys.hash_info.modulus: 0 for factor in range(1, 100)}

    with pytest.raises(DecodeError, match="map key must be a text string or byte string"):
        decode_message(cbor2.dumps([colliding]))


def test_deep_nesting_through_shared_references_is_refused() -> None:
    shareable, reference, one_item_array = b"\xd8\x1c", b"\xd8\x1d", b"\x81"
    levels = [shareable + one_item_array + b"\x00"]
    levels += [
        shareable + one_item_array + reference + cbor2.dumps(index) for index in range(20_000)
    ]
    deepest_as_map_key = b"\xa1" + reference + cbor2.dumps(len(levels) - 1) + b"\x00"
    payload = b"\x82\x9f" + b"".join(levels) + b"\xff" + deepest_as_map_key

    with pytest.raises(DecodeError, match="not valid CBOR"):
        decode_message(payload)


TOO_LARGE = 2**63
SCAN_NUMBERS = {
    "sl": lambda n: scan(sl=n),
    "seq": lambda n: scan(seq=n),
    "up": lambda n: scan(up=n),
    "id": lambda n: reading(id=n, val=1),
    "age": lambda n: reading(age=n, val=1),
    "val": lambda n: reading(val=n),
    "lost": lambda n: gap(lost=n),
    "gap seq": lambda n: gap(first={"boot": BOOT, "seq": n, "up": 1, "tk": False}),
    "gap up": lambda n: gap(last={"boot": BOOT, "seq": 1, "up": n, "tk": False}),
}


@pytest.mark.parametrize("field", SCAN_NUMBERS)
def test_a_number_that_the_database_cannot_hold_is_refused(field: str) -> None:
    """S-191: before, storing the message failed at every delivery."""
    record = SCAN_NUMBERS[field]
    decode_message(cbor2.dumps([record(TOO_LARGE - 1)]))
    for number in (TOO_LARGE, 2**64 - 1, 2**20_000):
        with pytest.raises(DecodeError, match=f"'{field.split()[-1]}'.*(too large|64 bits)"):
            decode_message(cbor2.dumps([record(number)]))


def test_a_negative_value_has_the_same_limit() -> None:
    (record,) = decode_message(cbor2.dumps([reading(val=-TOO_LARGE)]))
    assert record.readings[0].value == -TOO_LARGE
    with pytest.raises(DecodeError, match="'val' does not fit into 64 bits"):
        decode_message(cbor2.dumps([reading(val=-TOO_LARGE - 1)]))


@pytest.mark.parametrize("record", [scan(v=2**20_000), scan(seq=-(2**20_000)), scan(tk=2**20_000)])
def test_a_wrong_number_too_long_to_print_is_refused(record: Any) -> None:
    with pytest.raises(DecodeError, match="record 0: a field cannot be shown"):
        decode_message(cbor2.dumps([record]))


def test_payload_must_be_bytes() -> None:
    with pytest.raises(DecodeError, match="payload must be bytes, got str"):
        decode_message("[]")  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("record", "reason"),
    [
        ("text", "expected a map, got str"),
        (scan(v=2), "unknown record version 2"),
        (scan(v=True), "unknown record version True"),
        ({"v": 1, "dev": "DEV-1"}, "neither a scan record"),
        ({k: v for k, v in scan().items() if k != "seq"}, "missing field 'seq'"),
        (scan(extra=1), "unknown field 'extra'"),
        (scan(r=[]), "non-empty array"),
        (scan(seq=-1), "'seq' must be an unsigned integer"),
        (scan(up=True), "'up' must be an unsigned integer"),
        (scan(boot=b"short"), "'boot' must be 16 bytes"),
        (scan(dev=""), "'dev' must be text"),
        (scan(dev="x" * 65), "'dev' must be text"),
        (scan(tk="yes"), "'tk' must be a bool"),
        (scan(tk=True), "time known"),
        (scan(t=1), "time not known"),
        (reading(), "signal 2001\\): quality good must carry a value"),
        (reading(q=3, val=0), "quality fault must carry no value"),
        (reading(q=4, val=0), "quality unconfigured must carry no value"),
        (reading(q=9, val=0), "unknown quality 9"),
        (reading(val=1.5), "'val' must be an integer or a bool"),
        (scan(r=[5]), "reading 0 must be a map"),
        (gap(lost=0), "'lost' must be at least 1"),
        (gap(first="x"), "'gap.first' must be a map"),
        (gap(extra=1), "'gap': unknown field 'extra'"),
    ],
)
def test_malformed_record_names_the_record_and_the_reason(record: Any, reason: str) -> None:
    with pytest.raises(DecodeError, match=reason) as caught:
        decode_message(cbor2.dumps([scan(), record]))

    assert caught.value.record_index == 1
    assert str(caught.value).startswith("record 1: ")
