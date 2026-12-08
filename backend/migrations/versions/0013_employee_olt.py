"""Workforce OLT flag on employees.

Additive only: a new NOT NULL boolean with a false default, so every existing employee reads as not OLT
until the next Workforce upload that carries an OLT column. Plain SQL, so the hand-run upgrade script
does the same as an online migration.
"""
from alembic import op
import sqlalchemy as sa

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("employees") as batch:
        batch.add_column(sa.Column("olt", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    with op.batch_alter_table("employees") as batch:
        batch.drop_column("olt")
