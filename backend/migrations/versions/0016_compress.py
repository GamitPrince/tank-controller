"""Compress the readings and the minutes (S-185, step 4 of S-181).

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-30

On TimescaleDB, new slices (chunks) of ``reading_samples`` are 6 hours long instead of a day,
and a policy compresses each one an hour after it ends. ``reading_minutes`` is compressed after
7 days; its refresh is not touched and still covers 90 days. A late scan may still go into a
compressed slice, and the policy packs it later. The first run of the policies compresses what
is already there.

Elsewhere the tables stay plain, as in 0009, and this migration changes nothing.

Going back unpacks every slice, so it needs the disk space of the uncompressed tables and
blocks them while it runs. Stop the ingest first. Slices keep the length they were made with.
"""

import logging

import sqlalchemy as sa
from alembic import context, op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None

SAMPLES, MINUTES = "reading_samples", "reading_minutes"
OLD_SLICE, NEW_SLICE = "INTERVAL '1 day'", "INTERVAL '6 hours'"
KINDS = {SAMPLES: "TABLE", MINUTES: "MATERIALIZED VIEW"}
SORTED_BY = {SAMPLES: "t, sequence", MINUTES: "minute"}
# TimescaleDB by itself would look only every 3 hours for slices of 6 hours. Then more than
# S-181's 4 hours of readings would be uncompressed on average.
POLICIES = {
    SAMPLES: "after => INTERVAL '1 hour', schedule_interval => INTERVAL '15 minutes'",
    MINUTES: "after => INTERVAL '7 days', schedule_interval => INTERVAL '1 day'",
}

log = logging.getLogger(f"alembic.{__name__}")


def upgrade() -> None:
    if not _on_timescale():
        return
    _set_slice(NEW_SLICE)
    for name, kind in KINDS.items():
        op.execute(
            f"ALTER {kind} {name} SET (timescaledb.enable_columnstore,"
            " timescaledb.segmentby = 'device_id, signal_id',"
            f" timescaledb.orderby = '{SORTED_BY[name]}')"
        )
        op.execute(f"CALL add_columnstore_policy('{name}', {POLICIES[name]})")


def downgrade() -> None:
    if not _on_timescale():
        return
    for name, kind in KINDS.items():
        op.execute(f"CALL remove_columnstore_policy('{name}')")
        op.execute(
            f"SELECT decompress_chunk(c, if_compressed => true) FROM show_chunks('{name}') c"
        )
        op.execute(f"ALTER {kind} {name} SET (timescaledb.enable_columnstore = false)")
    _set_slice(OLD_SLICE)


def _set_slice(length: str) -> None:
    op.execute(f"SELECT set_chunk_time_interval('{SAMPLES}', {length})")


def _on_timescale() -> bool:
    """Whether 0009 made the samples a hypertable, not only whether the server could."""
    if context.is_offline_mode():
        log.warning("a script cannot ask for TimescaleDB: %s stays uncompressed", SAMPLES)
        return False
    db = op.get_bind()
    if db.dialect.name != "postgresql":
        return False
    view = "timescaledb_information.hypertables"
    if db.scalar(sa.text(f"SELECT to_regclass('{view}')")) is not None:
        query = sa.text(f"SELECT count(*) FROM {view} WHERE hypertable_name = '{SAMPLES}'")
        if db.scalar(query):
            return True
    log.warning("%s is not a TimescaleDB table: it stays uncompressed", SAMPLES)
    return False
