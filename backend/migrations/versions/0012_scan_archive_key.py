"""Each scan's raw archive key (S-124).

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-04

``scan_records.archive_key`` names the raw archive object of the message that
first brought the scan (ADR-0007 decision 5(a)). Only a scan with a key may have
its ``readings`` trimmed after 90 days; a scan stored before S-124, or with no
archive configured, keeps a NULL key and its readings forever.
"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None

ARCHIVE_KEY_MAX_CHARS = 512


def upgrade() -> None:
    op.add_column(
        "scan_records", sa.Column("archive_key", sa.String(ARCHIVE_KEY_MAX_CHARS), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("scan_records", "archive_key")
