from pathlib import Path

import pytest
from sqlalchemy import Engine, func, select, update
from sqlalchemy.orm import Session

from tankapi import trim
from tankapi.db import GapRow, ReadingRow, SampleRow, ScanRow
from tankapi.records import decode_message
from tankapi.store import store_message
from tankapi.trim import KEEP_DAYS, SECONDS_PER_DAY, trim_readings

pytestmark = pytest.mark.postgres

# The S-067 fixture: five scans, seq 0 to 2 time unknown, seq 3 and 4 time known.
BATCH = decode_message(
    bytes.fromhex((Path(__file__).parent / "fixtures" / "simulator-batch-cbor-hex.txt").read_text())
)
READINGS_PER_SCAN = 27
NEWEST_S = max(r.unix_time_s for r in BATCH if r.unix_time_s is not None)
# Just past 90 days after the newest scan: both time-known scans are old enough.
NOW_S = NEWEST_S + KEEP_DAYS * SECONDS_PER_DAY + 1


def store(engine: Engine, key: str | None) -> None:
    with Session(engine) as session:
        store_message(session, BATCH, archive_key=key)


def readings_by_sequence(engine: Engine) -> dict[int, int]:
    with Session(engine) as session:
        rows = session.execute(
            select(ScanRow.sequence, func.count(ReadingRow.position))
            .outerjoin(ReadingRow, ReadingRow.scan_record_id == ScanRow.id)
            .group_by(ScanRow.sequence)
        )
        return dict(rows.all())


def count(engine: Engine, model: type) -> int:
    with Session(engine) as session:
        return session.scalar(select(func.count()).select_from(model))


def run_trim(engine: Engine, now_s: float) -> int:
    with Session(engine) as session:
        return trim_readings(session, now_s)


def test_archived_time_known_readings_older_than_90_days_are_trimmed(engine: Engine) -> None:
    store(engine, "raw/key")
    samples = count(engine, SampleRow)

    assert run_trim(engine, NOW_S) == 2 * READINGS_PER_SCAN
    # Time-unknown scans keep their readings; every scan row stays.
    assert readings_by_sequence(engine) == {0: 27, 1: 27, 2: 27, 3: 0, 4: 0}
    assert count(engine, SampleRow) == samples


def test_a_second_run_deletes_nothing(engine: Engine) -> None:
    store(engine, "raw/key")
    run_trim(engine, NOW_S)

    assert run_trim(engine, NOW_S) == 0


def test_readings_within_90_days_stay(engine: Engine) -> None:
    store(engine, "raw/key")

    assert run_trim(engine, NEWEST_S + KEEP_DAYS * SECONDS_PER_DAY) == READINGS_PER_SCAN
    assert readings_by_sequence(engine)[4] == READINGS_PER_SCAN


def test_scans_without_an_archive_key_keep_their_readings(engine: Engine) -> None:
    store(engine, None)

    assert run_trim(engine, NOW_S) == 0
    assert count(engine, ReadingRow) == 5 * READINGS_PER_SCAN


def test_only_the_archived_scan_is_trimmed(engine: Engine) -> None:
    store(engine, None)
    with Session(engine) as session, session.begin():
        session.execute(update(ScanRow).where(ScanRow.sequence == 3).values(archive_key="raw/k"))

    assert run_trim(engine, NOW_S) == READINGS_PER_SCAN
    assert readings_by_sequence(engine)[3] == 0
    assert readings_by_sequence(engine)[4] == READINGS_PER_SCAN
    assert count(engine, GapRow) == 0


def test_main_trims_the_database_named_by_the_environment(
    engine: Engine, database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    store(engine, "raw/key")
    monkeypatch.setenv(trim.ENV_DATABASE_URL, database_url)

    assert trim.main() == 2 * READINGS_PER_SCAN
