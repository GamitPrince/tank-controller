"""Let the change log hold device claims and limits (S-209).

Revision ID: 0019
Revises: 0018
Create Date: 2027-01-01

``config_changes`` (0010) takes two more kinds: ``device_assignment``, a device claimed for a
tank or moved to it, and ``limits``, the limits of a tank or a plant. A change belongs to one
tank or, for a plant's limits, to one plant. The rows already there stay as they are, and so
do the triggers that refuse to change them. The backend's role needs no new right.

Going back stops if the log already holds one of the new kinds, because the old table has no
place for it and the log is never shortened.
"""

import sqlalchemy as sa
from alembic import context, op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None

TABLE = "config_changes"
ROW_ID = sa.BigInteger().with_variant(sa.Integer(), "sqlite")
PLANT_KEY = f"fk_{TABLE}_plant_id"
KIND = f"ck_{TABLE}_kind_known"
OLD_KINDS = "kind IN ('alarm_threshold', 'level_configuration')"
NEW_KINDS = "kind IN ('alarm_threshold', 'level_configuration', 'device_assignment', 'limits')"
NEW_CHECKS = {
    "tank_or_plant": "(tank_id IS NULL) <> (plant_id IS NULL)",
    "plant_has_limits_only": "plant_id IS NULL OR kind = 'limits'",
}


def upgrade() -> None:
    # In place on PostgreSQL. SQLite cannot alter a constraint, so Alembic copies the table there.
    with op.batch_alter_table(TABLE) as table:
        table.add_column(sa.Column("plant_id", ROW_ID, nullable=True))
        table.create_foreign_key(op.f(PLANT_KEY), "plants", ["plant_id"], ["id"])
        table.alter_column("tank_id", existing_type=ROW_ID, nullable=True)
        table.drop_constraint(op.f(KIND), type_="check")
        table.create_check_constraint(op.f(KIND), NEW_KINDS)
        for name, condition in NEW_CHECKS.items():
            table.create_check_constraint(op.f(f"ck_{TABLE}_{name}"), condition)
    _restore_sqlite_triggers()


def downgrade() -> None:
    _stop_if_a_new_kind_is_stored()
    with op.batch_alter_table(TABLE) as table:
        for name in NEW_CHECKS:
            table.drop_constraint(op.f(f"ck_{TABLE}_{name}"), type_="check")
        table.drop_constraint(op.f(KIND), type_="check")
        table.create_check_constraint(op.f(KIND), OLD_KINDS)
        table.alter_column("tank_id", existing_type=ROW_ID, nullable=False)
        table.drop_constraint(op.f(PLANT_KEY), type_="foreignkey")
        table.drop_column("plant_id")
    _restore_sqlite_triggers()


def _stop_if_a_new_kind_is_stored() -> None:
    if context.is_offline_mode():
        return  # No rows to look at; the old rule for the kind refuses them later.
    stored = op.get_bind().scalar(sa.text(f"SELECT count(*) FROM {TABLE} WHERE NOT {OLD_KINDS}"))
    if stored:
        raise RuntimeError(f"nothing changed: {stored} rows of {TABLE} are claims or limits")


def _restore_sqlite_triggers() -> None:
    """The copy on SQLite has none of the old table's triggers."""
    if op.get_context().dialect.name == "sqlite":
        for action in ("UPDATE", "DELETE"):
            op.execute(
                f"CREATE TRIGGER {TABLE}_no_{action.lower()} BEFORE {action} ON {TABLE} "
                f"BEGIN SELECT RAISE(ABORT, '{TABLE} is append-only'); END"
            )
