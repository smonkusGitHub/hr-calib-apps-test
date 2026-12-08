"""Retain each review's validated Workforce fields for administrator inspection."""
from alembic import context, op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade():
    target = op.create_table("cycle_workforce_snapshots",
        sa.Column("cycle_id", sa.String(36), sa.ForeignKey("review_cycles.id"), primary_key=True),
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), primary_key=True),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("batch_id", sa.String(36), sa.ForeignKey("import_batches.id"), nullable=False))
    if context.is_offline_mode():
        # The copy below only matters for existing snapshots. A SQL script is only valid when there are none.
        op.execute(
            "DO $$ BEGIN IF EXISTS (SELECT 1 FROM workforce_snapshots) THEN RAISE EXCEPTION"
            " 'workforce_snapshots has rows; run this migration online to keep review Workforce snapshots'; END IF; END $$")
        return
    connection = op.get_bind()
    metadata = sa.MetaData()
    snapshots = sa.Table("workforce_snapshots", metadata, autoload_with=connection)
    batches = sa.Table("import_batches", metadata, autoload_with=connection)
    employees = sa.Table("employees", metadata, autoload_with=connection)
    state = sa.Table("app_data_state", metadata, autoload_with=connection)
    # Only the existing current snapshot is recoverable. Never label today's
    # Workforce as an older year's extract or reconstruct it from test fixtures.
    query = sa.select(batches.c.cycle_id, snapshots.c.employee_id, snapshots.c.data, snapshots.c.batch_id).select_from(
        snapshots.join(batches, batches.c.id == snapshots.c.batch_id)
        .join(employees, employees.c.employee_id == snapshots.c.employee_id)
        .join(state, state.c.active_cycle_id == batches.c.cycle_id)
    ).where(employees.c.active.is_(True), batches.c.status == "committed")
    rows = [dict(row._mapping) for row in connection.execute(query)]
    if rows:
        connection.execute(target.insert(), rows)


def downgrade():
    raise RuntimeError("Restore a backup instead of deleting review Workforce snapshots")
