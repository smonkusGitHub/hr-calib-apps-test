"""Administrator-controlled calibration lock on accounts.

Additive only: a new NOT NULL boolean with a false default, so no account is locked by the upgrade.
Plain SQL, so the hand-run upgrade script does the same as an online migration.
"""
from alembic import op
import sqlalchemy as sa

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("app_users") as batch:
        batch.add_column(sa.Column("calibration_locked", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    with op.batch_alter_table("app_users") as batch:
        batch.drop_column("calibration_locked")
