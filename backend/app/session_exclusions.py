"""Saved choices produce a union of exclusions; removing one preserves overlaps."""
from sqlalchemy import select
from .models import SessionExclusion, SessionExclusionChoice


def choice_ids(choice):
    return set(choice.team_employee_ids) | ({choice.employee_id} if choice.hide_self else set())


def choices_for(db, session_id):
    return {row.employee_id: row for row in db.scalars(select(SessionExclusionChoice).where(
        SessionExclusionChoice.session_id == session_id))}


def ensure_choices(db, session_id):
    choices = choices_for(db, session_id)
    covered = set().union(*(choice_ids(row) for row in choices.values())) if choices else set()
    existing = set(db.scalars(select(SessionExclusion.employee_id).where(SessionExclusion.session_id == session_id)))
    for employee_id in existing - covered:
        row = SessionExclusionChoice(session_id=session_id, employee_id=employee_id, hide_self=True, team_employee_ids=[])
        db.add(row)
        choices[employee_id] = row
    return choices


def sync_exclusions(db, session_id):
    db.flush()
    choices = choices_for(db, session_id)
    target = set().union(*(choice_ids(row) for row in choices.values())) if choices else set()
    existing = {row.employee_id: row for row in db.scalars(select(SessionExclusion).where(SessionExclusion.session_id == session_id))}
    for employee_id in target - existing.keys():
        db.add(SessionExclusion(session_id=session_id, employee_id=employee_id))
    for employee_id in existing.keys() - target:
        db.delete(existing[employee_id])
    db.flush()
    return target
