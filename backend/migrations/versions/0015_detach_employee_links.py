"""Keep employee-to-Entra mappings and account employee links when employee rows are deleted.

Reset data (Configure -> Data) removes imported employee records but must keep each identity mapping and
each account's employee link, so they reconnect when the same employee IDs are uploaded again. This drops
only the two foreign keys that would forbid that; no row is changed. Without a matching active employee,
a mapping or link grants no employee-data access: every access path already requires a current employee.

PostgreSQL named these unnamed constraints <table>_<column>_fkey. If a name differs the upgrade fails and
rolls back rather than leaving a constraint in place silently.
"""
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None

LINKS = (("employee_identities", "employee_id"), ("app_users", "employee_id"))
SQLITE_NAMES = {"fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s"}


def upgrade():
    if op.get_context().dialect.name == "sqlite":
        # SQLite constraints are unnamed: name them by convention so batch mode can rebuild without them.
        for table, column in LINKS:
            with op.batch_alter_table(table, naming_convention=SQLITE_NAMES) as batch:
                batch.drop_constraint(f"fk_{table}_{column}_employees", type_="foreignkey")
    else:
        for table, column in LINKS:
            op.drop_constraint(f"{table}_{column}_fkey", table, type_="foreignkey")


def downgrade():
    for table, column in LINKS:
        with op.batch_alter_table(table) as batch:
            batch.create_foreign_key(f"{table}_{column}_fkey", "employees", [column], ["employee_id"])
