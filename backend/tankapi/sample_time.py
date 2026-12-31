"""The time ``t`` of a stored sample as Unix seconds, and back (S-183).

``reading_samples.t`` is a timestamp, because TimescaleDB needs one, while every rule and
every answer of the backend works in whole Unix seconds. PostgreSQL returns ``t`` in the
time zone of the session. SQLite returns it without a zone, and Python would then take it
for the computer's local time; it is always UTC (S-100).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

SECONDS_PER_DAY = 86_400
EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
LAST = datetime.max.replace(tzinfo=UTC)
LAST_UNIX_S = (LAST - EPOCH) // timedelta(seconds=1)
# The last second a reading can be stored at and read back (S-189): the end of the year 9998.
# PostgreSQL returns ``t`` in the session's zone, where the last hours of the year 9999 can fall
# into the year 10000, which Python cannot hold.
LAST_STORABLE_UNIX_S = (datetime(9999, 1, 1, tzinfo=UTC) - EPOCH) // timedelta(seconds=1) - 1


def to_unix_s(t: datetime) -> int:
    """A stored ``t`` as Unix seconds, whatever zone the computer or the session is in."""
    in_utc = t if t.tzinfo is not None else t.replace(tzinfo=UTC)
    return int(in_utc.timestamp())


def day_start(unix_s: int) -> int:
    """00:00:00 UTC of the day that ``unix_s`` lies in."""
    return unix_s - unix_s % SECONDS_PER_DAY


def range_bound(unix_s: int) -> datetime:
    """``unix_s`` as the bound of a query on ``t``, not as a time to store.

    A second past the last possible date becomes that date, after every stored sample.
    """
    return LAST if unix_s > LAST_UNIX_S else EPOCH + timedelta(seconds=unix_s)
