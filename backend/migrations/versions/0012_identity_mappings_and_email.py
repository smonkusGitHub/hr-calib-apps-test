"""Workforce email on employees (backfilled from retained snapshots) and employee -> Entra identity mappings.

Additive only: no existing column or row is removed or rewritten except filling the new, empty email
column from each employee's latest retained Workforce snapshot. Plain SQL, so the hand-run upgrade
script does the same as an online migration.
"""
from alembic import op
import sqlalchemy as sa

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("employees") as batch:
        batch.add_column(sa.Column("email", sa.String(254), nullable=True))
    # Backfill from the Workforce snapshot retained at the last import. Values that are blank or
    # longer than the column are left NULL rather than invented or truncated.
    if op.get_context().dialect.name == "sqlite":
        op.execute(sa.text(
            "UPDATE employees SET email = (SELECT json_extract(s.data, '$.email') FROM workforce_snapshots s"
            " WHERE s.employee_id = employees.employee_id"
            " AND length(trim(json_extract(s.data, '$.email'))) BETWEEN 1 AND 254)"))
    else:
        op.execute(sa.text(
            "UPDATE employees SET email = s.data->>'email' FROM workforce_snapshots s"
            " WHERE s.employee_id = employees.employee_id"
            " AND length(trim(s.data->>'email')) BETWEEN 1 AND 254"))
    # Employee -> Microsoft Entra user identity, imported by administrators. A mapping never grants
    # access, a role or HR team permissions; app_users remains the only source of access.
    op.create_table(
        "employee_identities",
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), primary_key=True),
        sa.Column("tenant_id", sa.String(36), nullable=False),
        sa.Column("object_id", sa.String(36), nullable=False),
        sa.Column("updated_by", sa.String(36), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("tenant_id", "object_id", name="uq_employee_identity_object"),
    )


def downgrade():
    op.drop_table("employee_identities")
    with op.batch_alter_table("employees") as batch:
        batch.drop_column("email")
