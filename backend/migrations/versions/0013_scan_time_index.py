"""Index the scans by device and time (S-180).

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-29

Finding a device's newest scan, or counting today's, read all of its scans without this
index, for every message stored (S-179).

The build blocks writes to ``scan_records`` while it runs. For a large live database,
build the index by hand with ``CREATE INDEX CONCURRENTLY``, check in ``pg_index`` that it
is valid, then run ``alembic stamp 0013``. There is no ``IF NOT EXISTS`` on purpose: it
would also accept an invalid or different index of the same name.
"""

from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

INDEX = "ix_scan_records_device_time"


def upgrade() -> None:
    op.create_index(INDEX, "scan_records", ["device_id", "unix_time_s"])


def downgrade() -> None:
    op.drop_index(INDEX, table_name="scan_records")
