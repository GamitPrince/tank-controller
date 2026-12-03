"""Add limits (max devices, max records/day) to plants and tanks (S-120).

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-03

Per-plant and per-tank quota enforcement. Each row stores its limits as JSON
text; the backend enforces on ingest and returns 429 when exceeded. Limits are
per-customer and reset daily (UTC 00:00).
"""

from alembic import op

import sqlalchemy as sa


revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("plants", sa.Column("limits", sa.Text(), nullable=True))
    op.add_column("tanks", sa.Column("limits", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("tanks", "limits")
    op.drop_column("plants", "limits")
