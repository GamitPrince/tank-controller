"""The time ``t`` of a stored sample as Unix seconds, and back (S-183).

``reading_samples.t`` is a timestamp, because TimescaleDB needs one, while every rule and
every answer of the backend works in whole Unix seconds. PostgreSQL returns ``t`` in the
time zone of the session. SQLite returns it without a zone, and Python would then take it
for the computer's local time; it is always UTC (S-100).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
LAST = datetime.max.replace(tzinfo=UTC)
LAST_UNIX_S = (LAST - EPOCH) // timedelta(seconds=1)


def to_unix_s(t: datetime) -> int:
    """A stored ``t`` as Unix seconds, whatever zone the computer or the session is in."""
    in_utc = t if t.tzinfo is not None else t.replace(tzinfo=UTC)
    return int(in_utc.timestamp())


def range_bound(unix_s: int) -> datetime:
    """``unix_s`` as the bound of a query on ``t``, not as a time to store.

    A second past the last possible date becomes that date, after every stored sample.
    """
    return LAST if unix_s > LAST_UNIX_S else EPOCH + timedelta(seconds=unix_s)
