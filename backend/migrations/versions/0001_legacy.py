"""Create the original schema, or adopt a verified existing legacy database."""
from alembic import context, op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None

EMPLOYEE_COLUMNS = {
    "employee_id": sa.String(32), "employee_name": sa.String(120), "position_title": sa.String(160),
    "position_level": sa.String(32), "department": sa.String(80), "reports_to": sa.String(120),
    "dotted_line_to": sa.String(120), "employment_status": sa.String(32), "tenure_years": sa.Float(),
    "age": sa.Integer(), "gender": sa.String(32), "rating_overall_current": sa.Integer(),
    "rating_overall_calibrated": sa.Integer(), "rating_overall_last_year": sa.Integer(),
    "overall_summary_comments": sa.Text(), "rating_values": sa.Integer(), "comments_values": sa.Text(),
    "rating_team_leadership": sa.Integer(), "comments_team_leadership": sa.Text(),
    "rationale": sa.Text(), "updated_at": sa.DateTime(timezone=True),
}
NULLABLE = {"dotted_line_to", "rating_overall_current", "rating_overall_calibrated", "overall_summary_comments",
            "rating_values", "comments_values", "rating_team_leadership", "comments_team_leadership"}


def upgrade():
    if context.is_offline_mode():
        # A SQL script can't inspect first, so it only creates a new schema and refuses to touch an existing one.
        op.execute(
            "DO $$ BEGIN IF to_regclass('employees') IS NOT NULL OR to_regclass('objectives') IS NOT NULL"
            " OR to_regclass('calibration_events') IS NOT NULL THEN RAISE EXCEPTION"
            " 'Tables already exist; adopting a legacy database needs an online migration'; END IF; END $$")
        create_schema()
        return
    inspector = sa.inspect(op.get_bind())
    existing = set(inspector.get_table_names()) & {"employees", "objectives", "calibration_events"}
    if existing:
        expected = {"employees": set(EMPLOYEE_COLUMNS),
                    "objectives": {"id", "employee_id", "sort_order", "objective_name", "rating", "comments"},
                    "calibration_events": {"id", "employee_id", "from_rating", "to_rating", "rationale", "created_at"}}
        if existing != set(expected):
            raise RuntimeError("Incomplete legacy schema; do not stamp or overwrite this database")
        for table, columns in expected.items():
            actual = {column["name"] for column in inspector.get_columns(table)}
            if not columns.issubset(actual):
                raise RuntimeError(f"Unexpected legacy schema in {table}; inspect before migrating")
        return
    create_schema()


def create_schema():
    op.create_table("employees", *[
        sa.Column(name, column_type, primary_key=name == "employee_id", nullable=name in NULLABLE,
                  server_default=sa.func.now() if name == "updated_at" else None)
        for name, column_type in EMPLOYEE_COLUMNS.items()
    ])
    op.create_index("ix_employees_department", "employees", ["department"])
    op.create_index("ix_employees_reports_to", "employees", ["reports_to"])
    op.create_table("objectives",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("objective_name", sa.String(200), nullable=False),
        sa.Column("rating", sa.Integer()), sa.Column("comments", sa.Text()),
        sa.UniqueConstraint("employee_id", "sort_order", name="uq_objective_order"))
    op.create_index("ix_objectives_employee_id", "objectives", ["employee_id"])
    op.create_table("calibration_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), nullable=False),
        sa.Column("from_rating", sa.Integer()), sa.Column("to_rating", sa.Integer()),
        sa.Column("rationale", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.create_index("ix_calibration_events_employee_id", "calibration_events", ["employee_id"])


def downgrade():
    raise RuntimeError("This baseline may have adopted existing data; restore a backup instead of deleting it")
