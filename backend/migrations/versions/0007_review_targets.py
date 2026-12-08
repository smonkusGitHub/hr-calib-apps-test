"""Store an optional target rating distribution independently for each review."""
from alembic import op
import sqlalchemy as sa

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("review_cycles", sa.Column("target_distribution", sa.JSON(), nullable=True))


def downgrade():
    raise RuntimeError("Restore a backup instead of deleting saved review targets")
