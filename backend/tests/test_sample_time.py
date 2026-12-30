"""A stored ``t`` as Unix seconds, on any clock and either database (S-183)."""

import os
import subprocess
import sys
from datetime import UTC, datetime, timedelta, timezone

import pytest
from sqlalchemy import Engine, select, text
from sqlalchemy.orm import Session
from test_store import SIMULATOR_BATCH, store

from tankapi.db import SampleRow
from tankapi.sample_time import EPOCH, LAST, range_bound, to_unix_s

T = 1_763_683_203
INDIA = timezone(timedelta(hours=5, minutes=30))


@pytest.mark.parametrize(
    "stored",
    [
        datetime(2025, 11, 21, 0, 0, 3),  # as SQLite returns it
        datetime(2025, 11, 21, 0, 0, 3, tzinfo=UTC),
        datetime(2025, 11, 21, 5, 30, 3, tzinfo=INDIA),  # as PostgreSQL may return it
    ],
)
def test_every_form_of_a_time_is_the_same_second(stored: datetime) -> None:
    assert to_unix_s(stored) == T


def test_a_computer_that_is_not_on_utc_gives_the_same_second() -> None:
    # The zone is read when Python starts, so this needs a process of its own.
    code = (
        "from datetime import datetime; from tankapi.sample_time import to_unix_s;"
        "t = datetime(2025, 11, 21, 0, 0, 3); print(int(t.timestamp()), to_unix_s(t))"
    )
    environment = os.environ | {"TZ": "IST-5:30"}
    done = subprocess.run(
        [sys.executable, "-c", code], env=environment, capture_output=True, text=True, check=True
    )
    # Python alone takes the time for local time, 5.5 hours off.
    assert done.stdout.split() == [str(T - 19_800), str(T)]


@pytest.mark.postgres
def test_a_stored_time_comes_back_as_the_same_second(engine: Engine) -> None:
    store(engine, SIMULATOR_BATCH)

    with Session(engine) as session:
        if engine.dialect.name == "postgresql":
            session.execute(text("SET TIME ZONE 'Asia/Kolkata'"))
        first = select(SampleRow).where(SampleRow.position == 0)
        rows = session.scalars(first.where(SampleRow.t >= range_bound(T)).order_by(SampleRow.t))
        assert [to_unix_s(row.t) for row in rows] == [T, T + 1]
        assert session.scalars(first.where(SampleRow.t < range_bound(T))).all() == []


def test_a_bound_past_the_last_date_is_the_last_date() -> None:
    last_second = to_unix_s(LAST.replace(microsecond=0))
    assert range_bound(0) == EPOCH
    assert range_bound(last_second) == LAST.replace(microsecond=0)
    assert range_bound(last_second + 1) == range_bound(2**64) == LAST
