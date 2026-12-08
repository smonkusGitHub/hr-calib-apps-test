"""Widen exclusion_reason: "Inconsistent treatment across comparable roles" (46 chars) overflowed String(40) on PostgreSQL."""
from alembic import op
import sqlalchemy as sa

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade():
    # rationale_reason (String(60)) is left alone: its longest allowed value is 46 characters.
    with op.batch_alter_table("review_decisions") as batch:
        batch.alter_column("exclusion_reason", existing_type=sa.String(40), type_=sa.String(120),
                           existing_nullable=False)


def downgrade():
    raise RuntimeError("Restore a backup instead of truncating exclusion reasons")
