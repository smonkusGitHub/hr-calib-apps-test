"""Add identity, delegation, session visibility, and import provenance."""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("employees", sa.Column("manager_employee_id", sa.String(32), nullable=True))
    op.create_index("ix_employees_manager_employee_id", "employees", ["manager_employee_id"])
    op.add_column("calibration_events", sa.Column("actor_id", sa.String(36), nullable=True))
    op.add_column("calibration_events", sa.Column("session_id", sa.String(36), nullable=True))
    op.create_table("app_users",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("tenant_id", sa.String(36), nullable=False), sa.Column("object_id", sa.String(36), nullable=False),
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id")),
        sa.Column("role", sa.String(20), nullable=False), sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("invited_by", sa.String(36)), sa.UniqueConstraint("tenant_id", "object_id", name="uq_user_identity"))
    op.create_table("team_grants",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("app_users.id"), nullable=False),
        sa.Column("manager_employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), nullable=False),
        sa.Column("can_calibrate", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("user_id", "manager_employee_id", name="uq_team_grant"))
    op.create_table("calibration_sessions",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("name", sa.String(120), nullable=False),
        sa.Column("manager_employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), nullable=False),
        sa.Column("owner_id", sa.String(36), sa.ForeignKey("app_users.id"), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False), sa.Column("revision", sa.Integer(), nullable=False))
    op.create_table("session_members",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("session_id", sa.String(36), sa.ForeignKey("calibration_sessions.id"), nullable=False),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("app_users.id"), nullable=False),
        sa.Column("can_manage", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("session_id", "user_id", name="uq_session_member"))
    op.create_table("session_exclusions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("session_id", sa.String(36), sa.ForeignKey("calibration_sessions.id"), nullable=False),
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), nullable=False),
        sa.UniqueConstraint("session_id", "employee_id", name="uq_session_exclusion"))
    op.create_table("access_audit",
        sa.Column("id", sa.Integer(), primary_key=True), sa.Column("actor_id", sa.String(36), nullable=False),
        sa.Column("action", sa.String(40), nullable=False), sa.Column("target_id", sa.String(80), nullable=False),
        sa.Column("detail", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.create_table("review_cycles",
        sa.Column("id", sa.String(36), primary_key=True), sa.Column("name", sa.String(100), unique=True, nullable=False),
        sa.Column("locked", sa.Boolean(), nullable=False))
    op.create_table("import_batches",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("cycle_id", sa.String(36), sa.ForeignKey("review_cycles.id"), nullable=False),
        sa.Column("source", sa.String(20), nullable=False), sa.Column("status", sa.String(20), nullable=False),
        sa.Column("workforce_sha256", sa.String(64), nullable=False), sa.Column("pdp_sha256", sa.String(64), nullable=False),
        sa.Column("actor_id", sa.String(36), nullable=False), sa.Column("summary", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))


def downgrade():
    raise RuntimeError("Access and audit records must be preserved; restore a backup for rollback")
