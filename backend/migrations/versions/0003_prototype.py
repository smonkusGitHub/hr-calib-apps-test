"""Separate storage for synthetic prototype snapshots."""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("prototype_assessments",
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), primary_key=True),
        sa.Column("data", sa.JSON(), nullable=False))


def downgrade():
    raise RuntimeError("Preserve prototype state; restore a backup for rollback")
