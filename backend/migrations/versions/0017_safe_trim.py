"""Leave the deleting of old readings to our own trim (S-186, step 5 of S-181).

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-30

TimescaleDB's 90-day policy on ``reading_samples`` (0009) goes, because it drops readings that
the raw archive may not hold. ``tankapi.trim`` replaces it; without a run of the trim nothing
is deleted any more. The two indexes serve the trim: the scans that alarm events refer to, and
the oldest scan that is not archived.

Going back restores the policy, and with it the old fault: it drops every slice older than 90
days, archived or not. Its first run is a day later, so that there is time to pause it.

The indexes block writes to their tables while they are built.
"""

import logging

import sqlalchemy as sa
from alembic import context, op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None

SAMPLES = "reading_samples"
KEEP_SAMPLES = "INTERVAL '90 days'"
EVENT_SCAN_INDEX = "ix_alarm_events_scan_record_id"
NOT_ARCHIVED_INDEX = "ix_scan_records_not_archived"
NOT_ARCHIVED = sa.text("archive_key IS NULL")

log = logging.getLogger(f"alembic.{__name__}")


def upgrade() -> None:
    op.create_index(EVENT_SCAN_INDEX, "alarm_events", ["scan_record_id"])
    op.create_index(
        NOT_ARCHIVED_INDEX,
        "scan_records",
        ["unix_time_s"],
        sqlite_where=NOT_ARCHIVED,
        postgresql_where=NOT_ARCHIVED,
    )
    if _on_timescale():
        op.execute(f"SELECT remove_retention_policy('{SAMPLES}')")


def downgrade() -> None:
    if _on_timescale():
        op.execute(
            f"SELECT alter_job(add_retention_policy('{SAMPLES}', {KEEP_SAMPLES}),"
            " next_start => now() + INTERVAL '1 day')"
        )
    op.drop_index(NOT_ARCHIVED_INDEX, table_name="scan_records")
    op.drop_index(EVENT_SCAN_INDEX, table_name="alarm_events")


def _on_timescale() -> bool:
    """Whether 0009 made the samples a hypertable, not only whether the server could."""
    if context.is_offline_mode():
        log.warning("a script cannot ask for TimescaleDB: a 90-day policy is left as it is")
        return False
    db = op.get_bind()
    if db.dialect.name != "postgresql":
        return False
    view = "timescaledb_information.hypertables"
    if db.scalar(sa.text(f"SELECT to_regclass('{view}')")) is None:
        return False
    query = sa.text(f"SELECT count(*) FROM {view} WHERE hypertable_name = '{SAMPLES}'")
    return bool(db.scalar(query))
