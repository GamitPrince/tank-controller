"""Keep each reading once (S-184, step 3 of S-181).

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-30

``readings`` loses the readings of scans with a known time, because ``reading_samples`` holds
them complete (0014), and becomes ``untimed_readings``: the readings of scans whose time was
not known. Before anything is removed, each of them is compared with its sample, column by
column. One that is missing or different stops the migration, and nothing is changed.

A rename keeps the rights of the backend's role. Stop the ingest while this runs.

Going back copies the timed readings from ``reading_samples``. A sample that was dropped does
not return; one whose scan is gone stays where it is, since ``readings`` needs the scan.
"""

from alembic import context, op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None

OLD, NEW = "readings", "untimed_readings"
# Fault (3) and unconfigured (4) carry no value; every other quality carries exactly one.
VALUE_MATCHES_QUALITY = (
    "(quality IN (3, 4) AND value_int IS NULL AND value_bool IS NULL)"
    " OR (quality NOT IN (3, 4) AND (value_int IS NULL) <> (value_bool IS NULL))"
)
CHECKS = {
    "quality_known": "quality BETWEEN 0 AND 4",
    "value_matches_quality": VALUE_MATCHES_QUALITY,
}
CHECKS |= {f"{column}_uint": f"{column} >= 0" for column in ("position", "signal_id", "age_ms")}
COLUMNS = "position, signal_id, quality, age_ms, value_int, value_bool"
VALUES = ("value_int", "value_bool")
SAME_SCAN = "p.device_id = s.device_id AND p.boot_id = s.boot_id AND p.sequence = s.sequence"
# SQLite keeps a time as text, in the form SQLAlchemy writes it.
SCAN_TIME = {
    "postgresql": "to_timestamp(s.unix_time_s)",
    "sqlite": "strftime('%Y-%m-%d %H:%M:%S.000000', s.unix_time_s, 'unixepoch')",
}


def upgrade() -> None:
    _stop_if_a_sample_is_missing()
    op.execute(
        f"DELETE FROM {OLD} WHERE scan_record_id IN (SELECT id FROM scan_records WHERE time_known)"
    )
    _rename(OLD, NEW)


def downgrade() -> None:
    _rename(NEW, OLD)
    columns = ", ".join(f"p.{column}" for column in COLUMNS.split(", "))
    op.execute(
        f"INSERT INTO {OLD} (scan_record_id, {COLUMNS})"
        f" SELECT s.id, {columns} FROM reading_samples p JOIN scan_records s ON {SAME_SCAN}"
    )


def _stop_if_a_sample_is_missing() -> None:
    found = f"FROM {OLD} r JOIN scan_records s ON s.id = r.scan_record_id WHERE s.time_known"
    same = [
        SAME_SCAN,
        f"p.t = {SCAN_TIME[op.get_context().dialect.name]}",
        "p.signal_list_version = s.signal_list_version",
        *(f"p.{c} = r.{c}" for c in ("position", "signal_id", "quality", "age_ms")),
        *(f"(p.{c} = r.{c} OR (p.{c} IS NULL AND r.{c} IS NULL))" for c in VALUES),
    ]
    missing_rows = (
        f"{found} AND NOT EXISTS (SELECT 1 FROM reading_samples p WHERE {' AND '.join(same)})"
    )
    problem = f"rows of {OLD} have no equal row in reading_samples"
    if context.is_offline_mode():
        # Nobody to ask while the script is written, so the script itself asks.
        op.execute(
            "DO $$ DECLARE missing bigint;"
            f" BEGIN SELECT count(*) INTO missing {missing_rows};"
            " IF missing > 0 THEN RAISE EXCEPTION USING"
            f" MESSAGE = 'nothing changed: ' || missing || ' {problem}'; END IF; END $$"
        )
        return
    missing = op.get_bind().exec_driver_sql(f"SELECT count(*) {missing_rows}").scalar()
    if missing:
        raise RuntimeError(f"nothing changed: {missing} {problem}")


def _rename(old: str, new: str) -> None:
    """The table and every constraint named after it."""
    op.rename_table(old, new)
    # In place on PostgreSQL. SQLite cannot alter a constraint, so Alembic copies the table there.
    with op.batch_alter_table(new) as table:
        for name, condition in CHECKS.items():
            table.drop_constraint(op.f(f"ck_{old}_{name}"), type_="check")
            table.create_check_constraint(op.f(f"ck_{new}_{name}"), condition)
        table.drop_constraint(op.f(f"fk_{old}_scan_record_id"), type_="foreignkey")
        table.create_foreign_key(
            op.f(f"fk_{new}_scan_record_id"), "scan_records", ["scan_record_id"], ["id"]
        )
        table.drop_constraint(op.f(f"pk_{old}"), type_="primary")
        table.create_primary_key(op.f(f"pk_{new}"), ["scan_record_id", "position"])
