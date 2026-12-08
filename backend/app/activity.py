"""Administrator activity feed for company mode.

Reads three existing tables (access_audit, calibration_events, import_runs) and returns the same
entry shape as the prototype audit list. Nothing is written and no schema is needed.
"""
from datetime import datetime, timezone

from sqlalchemy import and_, select
from sqlalchemy.orm import Session

from .imports import RESTRICTED_WORKFORCE_KEYS
from .models import AccessAudit, AppUser, CalibrationEvent, CalibrationSession, Employee, ImportRun, ReviewCycle

# Metadata rows and per-step upload rows are not activities in their own right: calibration_history
# is folded into its calibration event, and an upload is reported once, when the run is committed.
HIDDEN_ACTIONS = frozenset({"calibration_history", "import_run_preview", "import_staged", "import_committed"})
INTERNAL_DETAIL_KEYS = frozenset({"event_id", "decision_id"})
ROLE_LABELS = {"administrator": "Administrator", "manager": "Manager", "hr_partner": "HR partner"}
FIXED_TARGETS = {"definitions": "Definitions", "about": "About", "theme": "Theme & colours"}
RESTRICTED = frozenset(key.lower() for key in RESTRICTED_WORKFORCE_KEYS)


def _normal(key: str) -> str:
    return str(key).strip().lower().replace(" ", "_")


def clean_detail(value):
    """Drop restricted workforce fields and internal ids, at any depth."""
    if isinstance(value, dict):
        return {key: clean_detail(item) for key, item in value.items()
                if _normal(key) not in RESTRICTED and key not in INTERNAL_DETAIL_KEYS}
    if isinstance(value, list):
        return [clean_detail(item) for item in value]
    return value


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _iso(value: datetime) -> str:
    return value.isoformat() + ("Z" if value.tzinfo is None else "")


def account_label(user_id: str | None, users: dict[str, AppUser], people: dict[str, str]) -> str:
    """Employee name when the account is linked to one, otherwise the role plus a short id."""
    if not user_id:
        return "Not recorded"
    user = users.get(user_id)
    if user is None:
        return f"Unknown account ({user_id[:8]})"
    name = people.get(user.employee_id) if user.employee_id else None
    return name or f"{ROLE_LABELS.get(user.role, 'Account')} ({user.id[:8]})"


def _upload_summary(row: AccessAudit, summary: dict | None) -> tuple[str, dict]:
    detail = row.detail or {}
    summary = summary or {}
    years = detail.get("years") or [item.get("year") for item in summary.get("years", []) if item.get("year")]
    workforce = summary.get("workforce_uploaded", True)
    pdp = summary.get("pdp_uploaded", bool(years))
    source = "Workforce and PDP" if workforce and pdp else "Workforce" if workforce else "PDP"
    label = f"{source} data"
    return label, {"source": source, "status": "Committed", "review_year": ", ".join(sorted(str(y) for y in years)) or "Not recorded",
                   "workforce_uploaded": bool(workforce), "pdp_uploaded": bool(pdp)}


def activity_entries(db: Session, *, limit: int, offset: int = 0) -> list[dict]:
    """Newest-first activity. Each source is read to `offset + limit` rows, then merged and sliced."""
    window = limit + offset
    paired_reason = and_(AccessAudit.action == "rationale_reason", select(CalibrationEvent.id).where(
        CalibrationEvent.employee_id == AccessAudit.target_id, CalibrationEvent.actor_id == AccessAudit.actor_id,
        CalibrationEvent.created_at == AccessAudit.created_at).exists())
    audits = list(db.scalars(select(AccessAudit).where(AccessAudit.action.not_in(HIDDEN_ACTIONS), ~paired_reason)
                             .order_by(AccessAudit.created_at.desc(), AccessAudit.id.desc()).limit(window)))
    events = list(db.scalars(select(CalibrationEvent).order_by(CalibrationEvent.created_at.desc(), CalibrationEvent.id.desc()).limit(window)))
    event_employees = {event.employee_id for event in events}
    event_ids = {event.id for event in events}
    metadata: dict[int, dict] = {}
    reasons: list[AccessAudit] = []
    if event_employees:
        for row in db.scalars(select(AccessAudit).where(AccessAudit.action.in_(("calibration_history", "rationale_reason")),
                                                        AccessAudit.target_id.in_(event_employees))):
            if row.action == "calibration_history" and (row.detail or {}).get("event_id") in event_ids:
                metadata[row.detail["event_id"]] = row.detail
            elif row.action == "rationale_reason":
                reasons.append(row)

    run_ids = {row.target_id for row in audits if row.action == "import_run_commit"}
    runs = {run_id: summary for run_id, summary in db.execute(select(ImportRun.id, ImportRun.summary).where(ImportRun.id.in_(run_ids)))} if run_ids else {}
    years = {cycle.id: cycle.name for cycle in db.scalars(select(ReviewCycle))}

    user_ids = {row.actor_id for row in audits} | {row.target_id for row in audits} | {event.actor_id for event in events if event.actor_id}
    users = {user.id: user for user in db.scalars(select(AppUser).where(AppUser.id.in_(user_ids)))} if user_ids else {}
    session_ids = {row.target_id for row in audits}
    sessions = {s.id: s.name for s in db.scalars(select(CalibrationSession).where(CalibrationSession.id.in_(session_ids)))} if session_ids else {}
    employee_ids = {user.employee_id for user in users.values() if user.employee_id} | {row.target_id for row in audits} | event_employees
    for row in audits:
        employee_ids.update(value for value in ((row.detail or {}).get(key) for key in ("manager_employee_id", "employee_id")) if isinstance(value, str))
    people = {e.employee_id: e.employee_name for e in db.scalars(select(Employee).where(Employee.employee_id.in_(employee_ids)))} if employee_ids else {}

    entries: list[tuple[datetime, int, dict]] = []
    for row in audits:
        detail = clean_detail(row.detail or {})
        if detail.get("cycle_id"):
            detail["review_year"] = years.get(detail["cycle_id"], "Not recorded")
        if row.target_id in people:
            detail["employee"] = people[row.target_id]
        for key in ("manager_employee_id", "employee_id"):
            if key in detail:
                detail["manager" if key.startswith("manager") else "employee"] = people.get(detail[key], "Not recorded")
        label = (people.get(row.target_id) or years.get(row.target_id) or sessions.get(row.target_id)
                 or (account_label(row.target_id, users, people) if row.target_id in users else None)
                 or FIXED_TARGETS.get(row.target_id) or "Organisation settings")
        if row.action == "import_run_commit":
            label, detail = _upload_summary(row, runs.get(row.target_id))
        entries.append((_aware(row.created_at), row.id, {
            "actor": account_label(row.actor_id, users, people), "actor_id": row.actor_id, "action": row.action,
            "target": row.target_id, "target_label": label, "created_at": _iso(row.created_at), "detail": detail}))

    for event in events:
        info = metadata.get(event.id, {})
        reason = next((a for a in reasons if a.target_id == event.employee_id and a.actor_id == event.actor_id
                       and a.created_at == event.created_at and (a.detail or {}).get("cycle_id") == event.cycle_id), None)
        action = ("calibration_reversed" if info.get("kind") == "reversal"
                  else "rationale_updated" if info.get("kind") == "rationale" or event.from_rating == event.to_rating
                  else "calibration_changed")
        name = people.get(event.employee_id, "Employee")
        entries.append((_aware(event.created_at), event.id, {
            "actor": account_label(event.actor_id, users, people), "actor_id": event.actor_id, "action": action,
            "target": event.employee_id, "target_label": name, "created_at": _iso(event.created_at),
            "detail": clean_detail({"employee": name, "review_year": years.get(event.cycle_id, "Not recorded"),
                "role_at_time": info.get("actor_role", "Not recorded"), "previous_rating": event.from_rating,
                "new_rating": event.to_rating, "reason": info.get("reason") or ((reason.detail or {}).get("reason", "") if reason else ""),
                "rationale": event.rationale, "previous_rationale": info.get("previous_rationale", "Not recorded"),
                "retained_rationale": info.get("retained_rationale", False)})}))

    entries.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return [entry for _, _, entry in entries[offset:offset + limit]]
