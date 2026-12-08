"""Review eligibility, rationale reasons and administrator content."""
from alembic import op
import sqlalchemy as sa

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("review_decisions",
        sa.Column("cycle_id", sa.String(36), sa.ForeignKey("review_cycles.id"), primary_key=True),
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), primary_key=True),
        sa.Column("excluded", sa.Boolean(), nullable=True),
        sa.Column("exclusion_reason", sa.String(40), nullable=False),
        sa.Column("rationale_reason", sa.String(60), nullable=False))
    op.create_table("published_content",
        sa.Column("key", sa.String(30), primary_key=True),
        sa.Column("data", sa.JSON(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False))


def downgrade():
    op.drop_table("published_content")
    op.drop_table("review_decisions")
