"""Count each device's scans of a day as they are stored (S-190).

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-31

``daily_scan_counts`` holds one row per device and UTC day, by the scans' own time. The daily
limit check adds up a few of these rows instead of counting the whole day's scans for every
message. The scans already stored are counted here once; scans of unknown time belong to no day.

Stop the ingest while this runs: a scan stored by the old code meanwhile is not counted. Run
``backend/sql/backend-role-grants.sql`` afterwards, or the backend cannot store any message.
Going back loses only the counts, which the scans can give again.
"""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None

COUNTS = "daily_scan_counts"
DAY = "unix_time_s / 86400 * 86400"


def upgrade() -> None:
    op.create_table(
        COUNTS,
        sa.Column("device_id", sa.String(64), nullable=False),
        sa.Column("day_start_unix_s", sa.BigInteger(), nullable=False),
        sa.Column("scans", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint("device_id", "day_start_unix_s", name=op.f(f"pk_{COUNTS}")),
        sa.CheckConstraint(
            "day_start_unix_s >= 0 AND day_start_unix_s % 86400 = 0",
            name=op.f(f"ck_{COUNTS}_whole_utc_day"),
        ),
        sa.CheckConstraint("scans > 0", name=op.f(f"ck_{COUNTS}_scans_positive")),
    )
    op.execute(
        f"INSERT INTO {COUNTS} (device_id, day_start_unix_s, scans)"
        f" SELECT device_id, {DAY}, count(*) FROM scan_records"
        f" WHERE unix_time_s IS NOT NULL GROUP BY device_id, {DAY}"
    )


def downgrade() -> None:
    op.drop_table(COUNTS)
