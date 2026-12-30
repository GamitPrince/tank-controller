"""Give each stored sample its full data (S-182, step 1 of S-181).

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-30

A row of ``reading_samples`` gets its reading's age and its scan's boot ID, sequence and
signal list version, so it needs no other table. The new primary key also serves the reads,
so the separate index goes, and so does the link to ``scan_records``. The rules of
``readings`` (0001) apply here too.

The table is changed in place: ``reading_minutes`` hangs on it, and minutes older than the
samples could not be calculated again. Every row is rewritten and the table is blocked while
this runs, so on a large live database stop the ingest first.

A row that cannot be filled in stops the migration before anything is changed: the trim of
S-124 may have deleted the reading of a sample just over 90 days old. Its age is not invented.
"""

import sqlalchemy as sa
from alembic import context, op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None

TABLE = "reading_samples"
PRIMARY_KEY = f"pk_{TABLE}"
FOREIGN_KEY = f"fk_{TABLE}_scan_record_id"
INDEX = f"ix_{TABLE}_device_signal_t"
ROW_ID = sa.BigInteger().with_variant(sa.Integer(), "sqlite")
BOOT_ID_BYTES = 16
# Fault (3) and unconfigured (4) carry no value; every other quality carries exactly one.
VALUE_MATCHES_QUALITY = (
    "(quality IN (3, 4) AND value_int IS NULL AND value_bool IS NULL)"
    " OR (quality NOT IN (3, 4) AND (value_int IS NULL) <> (value_bool IS NULL))"
)
NEW_COLUMNS = {
    "age_ms": sa.BigInteger(),
    "boot_id": sa.LargeBinary(BOOT_ID_BYTES),
    "sequence": sa.BigInteger(),
    "signal_list_version": sa.BigInteger(),
}
NOT_NEGATIVE = ("position", "signal_id", "age_ms", "sequence", "signal_list_version")
CHECKS = {"value_matches_quality": VALUE_MATCHES_QUALITY} | {
    f"{column}_uint": f"{column} >= 0" for column in NOT_NEGATIVE
}
SAME_READING = (
    f"r.scan_record_id = {TABLE}.scan_record_id AND r.position = {TABLE}.position"
    " AND s.id = r.scan_record_id"
)
SAME_SCAN = (
    f"s.device_id = {TABLE}.device_id AND s.boot_id = {TABLE}.boot_id"
    f" AND s.sequence = {TABLE}.sequence"
)


def upgrade() -> None:
    _stop_if_any_lacks("reading", f"readings r, scan_records s WHERE {SAME_READING}")
    for name, kind in NEW_COLUMNS.items():
        op.add_column(TABLE, sa.Column(name, kind, nullable=True))
    op.execute(
        f"UPDATE {TABLE} SET age_ms = r.age_ms, boot_id = s.boot_id, sequence = s.sequence,"
        " signal_list_version = s.signal_list_version"
        f" FROM readings r, scan_records s WHERE {SAME_READING}"
    )
    # In place on PostgreSQL. SQLite cannot alter a key, so Alembic copies the table there.
    with op.batch_alter_table(TABLE) as table:
        for name, kind in NEW_COLUMNS.items():
            table.alter_column(name, existing_type=kind, nullable=False)
        table.drop_index(INDEX)
        table.drop_constraint(op.f(FOREIGN_KEY), type_="foreignkey")
        table.drop_constraint(op.f(PRIMARY_KEY), type_="primary")
        table.create_primary_key(
            op.f(PRIMARY_KEY), ["device_id", "signal_id", "t", "sequence", "boot_id", "position"]
        )
        table.drop_column("scan_record_id")
        for name, condition in CHECKS.items():
            table.create_check_constraint(op.f(f"ck_{TABLE}_{name}"), condition)


def downgrade() -> None:
    _stop_if_any_lacks("scan", f"scan_records s WHERE {SAME_SCAN}")
    op.add_column(TABLE, sa.Column("scan_record_id", ROW_ID, nullable=True))
    op.execute(f"UPDATE {TABLE} SET scan_record_id = s.id FROM scan_records s WHERE {SAME_SCAN}")
    with op.batch_alter_table(TABLE) as table:
        table.alter_column("scan_record_id", existing_type=ROW_ID, nullable=False)
        for name in CHECKS:
            table.drop_constraint(op.f(f"ck_{TABLE}_{name}"), type_="check")
        table.drop_constraint(op.f(PRIMARY_KEY), type_="primary")
        table.create_primary_key(op.f(PRIMARY_KEY), ["scan_record_id", "position", "t"])
        table.create_foreign_key(op.f(FOREIGN_KEY), "scan_records", ["scan_record_id"], ["id"])
        for name in NEW_COLUMNS:
            table.drop_column(name)
        table.create_index(INDEX, ["device_id", "signal_id", "t"])


def _stop_if_any_lacks(what: str, matching: str) -> None:
    if context.is_offline_mode():
        return  # No rows to look at; the NOT NULL of the new column refuses them later.
    query = f"SELECT count(*) FROM {TABLE} WHERE NOT EXISTS (SELECT 1 FROM {matching})"
    missing = op.get_bind().scalar(sa.text(query))
    if missing:
        raise RuntimeError(f"nothing changed: {missing} rows of {TABLE} have no {what} any more")
