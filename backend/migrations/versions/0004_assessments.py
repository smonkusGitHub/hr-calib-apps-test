"""Persist minimised Workforce data, cycle assessments and staged imports."""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("employees") as batch:
        for name, typ in [("tenure_years", sa.Float()), ("age", sa.Integer()),
                          ("gender", sa.String(32)), ("rating_overall_last_year", sa.Integer())]:
            batch.alter_column(name, existing_type=typ, nullable=True)
        batch.add_column(sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.true()))
        batch.create_index("ix_employees_active", ["active"])
    with op.batch_alter_table("review_cycles") as batch:
        batch.add_column(sa.Column("previous_cycle_id", sa.String(36), nullable=True))
        batch.create_foreign_key("fk_previous_cycle", "review_cycles", ["previous_cycle_id"], ["id"])
    for table in ["calibration_sessions", "calibration_events"]:
        with op.batch_alter_table(table) as batch:
            batch.add_column(sa.Column("cycle_id", sa.String(36), nullable=True))
            batch.create_foreign_key(f"fk_{table}_cycle", "review_cycles", ["cycle_id"], ["id"])
    op.create_table("app_data_state", sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("active_cycle_id", sa.String(36), sa.ForeignKey("review_cycles.id")),
        sa.Column("revision", sa.Integer(), nullable=False))
    op.execute(sa.text("INSERT INTO app_data_state (id, revision) VALUES (1, 0)"))
    op.create_table("workforce_snapshots",
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), primary_key=True),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("batch_id", sa.String(36), sa.ForeignKey("import_batches.id"), nullable=False))
    op.create_table("employee_assessments",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), nullable=False),
        sa.Column("cycle_id", sa.String(36), sa.ForeignKey("review_cycles.id"), nullable=False),
        sa.Column("source", sa.JSON(), nullable=False), sa.Column("calibrated_rating", sa.Integer()),
        sa.Column("rationale", sa.Text(), nullable=False), sa.Column("moderated", sa.Boolean(), nullable=False),
        sa.Column("review_required", sa.Boolean(), nullable=False),
        sa.Column("batch_id", sa.String(36), sa.ForeignKey("import_batches.id"), nullable=False),
        sa.UniqueConstraint("employee_id", "cycle_id", name="uq_assessment_cycle"))
    op.create_index("ix_employee_assessments_employee_id", "employee_assessments", ["employee_id"])
    op.create_index("ix_employee_assessments_cycle_id", "employee_assessments", ["cycle_id"])
    op.create_table("staged_imports",
        sa.Column("batch_id", sa.String(36), sa.ForeignKey("import_batches.id"), primary_key=True),
        sa.Column("fingerprint", sa.String(64), nullable=False, unique=True),
        sa.Column("data", sa.JSON()), sa.Column("baseline_revision", sa.Integer(), nullable=False))


def downgrade():
    raise RuntimeError("Restore a backup instead of deleting assessments and audit provenance")
