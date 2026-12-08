"""Preserve decimal source and restored ratings without integer coercion."""
from alembic import op
import sqlalchemy as sa

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade():
    fields = {
        "employees": ["rating_overall_current", "rating_overall_calibrated", "rating_overall_last_year", "rating_values", "rating_team_leadership"],
        "objectives": ["rating"],
        "calibration_events": ["from_rating", "to_rating"],
        "employee_assessments": ["calibrated_rating"],
    }
    for table, columns in fields.items():
        with op.batch_alter_table(table) as batch:
            for column in columns:
                batch.alter_column(column, existing_type=sa.Integer(), type_=sa.Float(), existing_nullable=True)


def downgrade():
    raise RuntimeError("Restore a backup instead of truncating decimal ratings")
