"""The measuring script of S-179 (bench/tiger_measure.py), on a small amount of data.

TEST DATA ONLY: the simulator's batches under made-up device names.
"""

import cbor2
import pytest
from conftest import POSTGRES
from sqlalchemy import Engine, func, select, text
from sqlalchemy.orm import Session

from bench import tiger_measure as bench
from tankapi.db import CustomerRow, SampleRow, ScanRow, UntimedReadingRow

ON_POSTGRES = pytest.mark.parametrize("dialect", [POSTGRES])
DEVICE = "BENCH-1"
START = 1_763_683_200
SCANS, BATCH = 60, 5
EMPTY_INDEX_BYTES = 8192


def batches() -> list[str]:
    """One minute of scans with a level, a contact and a health signal, five to a batch."""
    scans = [
        {
            "v": 1,
            "dev": "SIM-1",
            "sl": 1,
            "boot": bytes(16),
            "seq": n,
            "up": n * 1000,
            "tk": True,
            "t": START + n,
            "r": [
                {"id": 1001, "q": 0, "age": 5, "val": 12000 + n},
                {"id": 3021, "q": 0, "age": 5, "val": n % 2 == 0},
                {"id": 9001, "q": 0, "age": 5, "val": n},
            ],
        }
        for n in range(SCANS)
    ]
    return [cbor2.dumps(scans[n : n + BATCH]).hex() for n in range(0, SCANS, BATCH)]


def untimed_scan() -> str:
    """A scan from before the clock was set, alone in its batch."""
    [scan] = cbor2.loads(bytes.fromhex(batches()[0]))[:1]
    scan |= {"seq": SCANS, "tk": False, "r": scan["r"][:1]}
    del scan["t"]
    return cbor2.dumps([scan]).hex()


def count(engine: Engine, row: type) -> int:
    with Session(engine) as session:
        return session.scalar(select(func.count()).select_from(row))


def test_batches_take_the_device_name_and_lose_the_health_signals() -> None:
    records = [
        r for payload in bench.plant_batches(batches(), DEVICE) for r in cbor2.loads(payload)
    ]
    assert len(records) == SCANS
    assert {record["dev"] for record in records} == {DEVICE}
    assert {reading["id"] for record in records for reading in record["r"]} == {1001, 3021}


def test_a_database_with_other_data_is_refused(engine: Engine) -> None:
    with Session(engine) as session:
        bench.check_ours(session)
        session.add(CustomerRow(name="Someone else"))
        session.commit()
        with pytest.raises(bench.NotOurs):
            bench.check_ours(session)


@pytest.mark.postgres
def test_loading_stores_every_record_once(engine: Engine) -> None:
    first = bench.load(engine, batches(), [DEVICE])
    again = bench.load(engine, batches(), [DEVICE])
    assert (first["stored_records"], again["stored_records"]) == (SCANS, 0)
    assert first["messages"] == SCANS / BATCH
    assert first["messages_per_s"] > 0 and first["database_calls_per_message"] > 1
    assert count(engine, ScanRow) == SCANS
    with Session(engine) as session:
        assert session.scalar(select(func.count(ScanRow.archive_key))) == SCANS


@pytest.mark.postgres
def test_every_query_is_timed(engine: Engine) -> None:
    bench.load(engine, batches(), [DEVICE])
    timed = bench.queries(engine, DEVICE, repeats=3)
    assert len(timed) == 6
    assert all(0 < t["median_ms"] <= t["p95_ms"] for t in timed.values())


@ON_POSTGRES
def test_filling_copies_the_hour_back_in_time(engine: Engine) -> None:
    bench.load(engine, [*batches(), untimed_scan()], [DEVICE])
    assert bench.fill(engine, DEVICE, copies=2, noise=0, scans_only=False) == 2 * (SCANS + 1)
    assert bench.fill(engine, DEVICE, copies=1, noise=3, scans_only=False) == SCANS + 1
    assert count(engine, ScanRow) == 4 * (SCANS + 1)
    assert count(engine, SampleRow) == 4 * SCANS * 2
    assert count(engine, UntimedReadingRow) == 4
    with Session(engine) as session:
        timed = select(ScanRow.unix_time_s).where(ScanRow.time_known)
        times = {START + n - 3600 * k for n in range(SCANS) for k in range(4)}
        assert set(session.scalars(timed)) == times
        # Every sample is a copy of its own scan's.
        of_scan = (SampleRow.sequence == ScanRow.sequence) & (
            func.extract("epoch", SampleRow.t) == ScanRow.unix_time_s
        )
        matching = select(func.count()).select_from(SampleRow).join(ScanRow, of_scan)
        assert session.scalar(matching) == 4 * SCANS * 2
        # The copies without noise repeat the values exactly.
        same = select(func.count()).where(SampleRow.value_int == 12000)
        assert session.scalar(same) >= 3


@ON_POSTGRES
def test_filling_packed_makes_the_same_rows_and_compresses_them(engine: Engine) -> None:
    bench.load(engine, batches(), [DEVICE])
    # The second call fills the rest of a slice that the first has compressed.
    assert bench.fill_packed(engine, DEVICE, copies=27, noise=3) == 27 * SCANS
    assert bench.fill_packed(engine, DEVICE, copies=3, noise=3) == 3 * SCANS
    assert count(engine, SampleRow) == 31 * SCANS * 2
    with engine.connect() as db:
        chunks = text("SELECT bool_and(is_compressed) FROM timescaledb_information.chunks")
        assert db.scalar(chunks)
        assert db.scalar(text("SELECT count(*) FROM reading_minutes")) == 31 * 2
        # Nothing is left of the uncompressed rows, not even their empty index pages.
        left = db.scalars(text("SELECT pg_indexes_size(c) FROM show_chunks('reading_samples') c"))
        assert set(left) == {EMPTY_INDEX_BYTES}


@ON_POSTGRES
def test_compressing_keeps_every_row(engine: Engine) -> None:
    bench.load(engine, batches(), [DEVICE])
    before = {row["table"]: row for row in bench.sizes(engine)}
    bench.compress(engine)
    after = {row["table"]: row for row in bench.sizes(engine)}
    assert {name: row["rows"] for name, row in before.items()} == {
        "scan_records": SCANS,
        "reading_samples": SCANS * 2,
        "untimed_readings": 0,
        "reading_minutes": 2,
    }
    assert {n: r["rows"] for n, r in after.items()} == {n: r["rows"] for n, r in before.items()}
    assert all(row["data"] > 0 for row in after.values() if row["rows"])
    with engine.connect() as db:
        chunks = text("SELECT bool_and(is_compressed) FROM timescaledb_information.chunks")
        assert db.scalar(chunks)


@ON_POSTGRES
def test_the_single_table_is_only_a_comparison(engine: Engine) -> None:
    bench.load(engine, batches(), [DEVICE])
    result = bench.one_table(engine)
    assert result["rows"] == SCANS * 2 and result["compressed_per_row"] > 0
    with engine.connect() as db:
        assert db.scalar(text("SELECT to_regclass('bench_one_table')")) is None
