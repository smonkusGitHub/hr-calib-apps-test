"""Preserve Self/Team provenance alongside the existing effective exclusions."""
from alembic import context, op
import sqlalchemy as sa
from app.exclusion_choices import recover_choices

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    table = op.create_table("session_exclusion_choices",
        sa.Column("session_id", sa.String(36), sa.ForeignKey("calibration_sessions.id"), primary_key=True),
        sa.Column("employee_id", sa.String(32), sa.ForeignKey("employees.employee_id"), primary_key=True),
        sa.Column("hide_self", sa.Boolean(), nullable=False),
        sa.Column("team_employee_ids", sa.JSON(), nullable=False))
    if context.is_offline_mode():
        # Recovering choices needs Python over existing rows. A SQL script is only valid when there are none.
        op.execute(
            "DO $$ BEGIN IF EXISTS (SELECT 1 FROM session_exclusions) THEN RAISE EXCEPTION"
            " 'session_exclusions has rows; run this migration online to recover exclusion choices'; END IF; END $$")
        return
    connection = op.get_bind()
    metadata = sa.MetaData()
    exclusions = sa.Table("session_exclusions", metadata, autoload_with=connection)
    audits = sa.Table("access_audit", metadata, autoload_with=connection)
    employees = sa.Table("employees", metadata, autoload_with=connection)
    employee_ids = set(connection.scalars(sa.select(employees.c.employee_id)))
    by_session = {}
    for session_id, employee_id in connection.execute(sa.select(exclusions.c.session_id, exclusions.c.employee_id)):
        by_session.setdefault(session_id, set()).add(employee_id)
    for session_id, hidden in by_session.items():
        events = [(action, detail) for action, detail in connection.execute(sa.select(audits.c.action, audits.c.detail).where(
            audits.c.target_id == session_id, audits.c.action.in_(["session_hide", "session_restore"])).order_by(audits.c.id))]
        recovered = recover_choices(hidden, events)
        # Unresolvable historic identities remain individual exclusions.
        covered = set()
        valid = []
        for choice in recovered:
            if choice["employee_id"] not in employee_ids:
                continue
            covered.update(choice["team_employee_ids"])
            if choice["hide_self"]:
                covered.add(choice["employee_id"])
            valid.append({"session_id": session_id, **choice})
        valid.extend({"session_id": session_id, "employee_id": employee_id, "hide_self": True, "team_employee_ids": []}
                     for employee_id in hidden - covered)
        if valid:
            connection.execute(table.insert(), valid)


def downgrade():
    raise RuntimeError("Restore a backup instead of deleting saved exclusion provenance")
