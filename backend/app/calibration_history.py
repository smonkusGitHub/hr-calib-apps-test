"""Append-only decision metadata, committed with the existing calibration event."""
from sqlalchemy import select
from .models import AccessAudit, CalibrationEvent, Employee


def record_history(db, event, actor, *, kind, reason="", previous_rationale=""):
    latest = db.scalar(select(CalibrationEvent).where(
        CalibrationEvent.employee_id == event.employee_id,
        CalibrationEvent.cycle_id == event.cycle_id).order_by(CalibrationEvent.id.desc()).limit(1))
    decision_id = None
    if kind == "rationale" and latest and latest.actor_id == actor.id and latest.to_rating == event.to_rating:
        metadata = db.scalars(select(AccessAudit).where(AccessAudit.action == "calibration_history", AccessAudit.target_id == event.employee_id).order_by(AccessAudit.id.desc())).all()
        prior = next((a.detail for a in metadata if a.detail.get("event_id") == latest.id), {})
        if prior.get("kind") != "reversal":
            decision_id = prior.get("decision_id")
    person = db.get(Employee, actor.employee_id) if actor.employee_id else None
    db.add(event)
    db.flush()
    db.add(AccessAudit(actor_id=actor.id, action="calibration_history", target_id=event.employee_id, detail={
        "event_id": event.id, "decision_id": decision_id or event.id, "cycle_id": event.cycle_id,
        "kind": kind, "actor_name": person.employee_name if person else ("Administrator" if actor.role in {"admin", "administrator"} else actor.role),
        "actor_role": actor.role, "reason": reason, "previous_rationale": previous_rationale,
        "retained_rationale": kind == "rating" and bool(previous_rationale) and event.rationale == previous_rationale,
    }))


def history_payload(db, employee_id, cycle_id):
    events = db.scalars(select(CalibrationEvent).where(CalibrationEvent.employee_id == employee_id,
        CalibrationEvent.cycle_id == cycle_id).order_by(CalibrationEvent.id)).all()
    metadata = {a.detail["event_id"]: a.detail for a in db.scalars(select(AccessAudit).where(
        AccessAudit.action == "calibration_history", AccessAudit.target_id == employee_id)) if "event_id" in a.detail}
    groups = {}
    changes = 0
    for event in events:
        info = metadata.get(event.id, {})
        kind = info.get("kind") or ("rating" if event.from_rating != event.to_rating else "rationale")
        if event.from_rating != event.to_rating:
            changes += 1
        decision = info.get("decision_id", event.id)
        entry = {"id": event.id, "kind": kind, "from_rating": event.from_rating, "to_rating": event.to_rating,
            "rationale": event.rationale, "reason": info.get("reason", ""), "actor_id": event.actor_id,
            "actor_name": info.get("actor_name", "Earlier account" if event.actor_id else "Not recorded"),
            "actor_role": info.get("actor_role", "Not recorded"), "created_at": event.created_at.isoformat() + ("Z" if event.created_at.tzinfo is None else ""),
            "retained_rationale": info.get("retained_rationale", False), "metadata_recorded": bool(info)}
        groups.setdefault(decision, {"id": decision, "entries": []})["entries"].append(entry)
    return {"change_count": changes, "decisions": list(reversed(list(groups.values())))}
