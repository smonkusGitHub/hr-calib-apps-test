"""Administrator data maintenance: Clear calibrated data and Reset data (Configure -> Data).

Both run in company mode without prototype mode, behind require_admin, inside one transaction under the
shared data lock. Each has a preview with exact counts and a token; the confirmation needs the typed word
and the same token, so a preview made stale by any later change is refused.

Clear calibrated data (all review years): calibrated ratings go back to the imported source ratings and
rationales, rationale reasons and post-import review flags are cleared, with a reversal recorded in history
for every changed record. Evidence, Workforce data, review years, accounts, mappings, saved views, team and
proxy grants, review-exclusion decisions and calibration locks are kept. Refused while a review year is locked.

Reset data: imported workforce and PDP records, review years, calibration decisions and history, saved
views and team/proxy grants are removed. Accounts, roles, activation, calibration locks, administrator
access, published settings, identity mappings and each account's employee link are kept (plain IDs since
upgrade 0015), so they reconnect when the same employees are uploaded again and grant nothing meanwhile.
"""
import json
from hashlib import sha256

from fastapi import HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from .calibration_history import record_history
from .config import settings
from .import_service import bump_revision, lock_data, state_for
from .models import (AccessAudit, AppUser, CalibrationEvent, CalibrationSession, CycleWorkforceSnapshot, Employee,
                     EmployeeAssessment, EmployeeIdentity, ImportBatch, ImportRun, Objective, PrototypeAssessment,
                     PublishedContent, ReviewCycle, ReviewDecision, SessionExclusion, SessionExclusionChoice,
                     SessionMember, StagedImport, TeamGrant, WorkforceSnapshot)

CLEAR_WORD = "CLEAR"
RESET_WORD = "RESET"
CLEARED_RATIONALE = "Calibrated data cleared by administrator"
# Audit rows that are part of calibration history (they hold rationale text and names): removed by Reset.
HISTORY_AUDIT_ACTIONS = ("calibration_history", "rationale_reason")
# Deleted by Reset, in foreign-key order. Labels are what the preview shows.
RESET_DELETES = (
    (ReviewDecision, "Review decisions (exclusions and reasons)"),
    (CalibrationEvent, "Calibration history entries"),
    (SessionExclusionChoice, "Saved view selections"),
    (SessionExclusion, "Hidden employees in saved views"),
    (SessionMember, "Saved view members"),
    (CalibrationSession, "Saved views"),
    (TeamGrant, "Team and proxy grants"),
    (EmployeeAssessment, "PDP assessments (all review years)"),
    (CycleWorkforceSnapshot, "Workforce records by review year"),
    (WorkforceSnapshot, "Current Workforce records"),
    (PrototypeAssessment, "Starter sample assessments"),
    (Objective, "Employee goals"),
    (StagedImport, "Pending uploads"),
    (ImportRun, "Upload receipts"),
    (ImportBatch, "Upload history"),
    (Employee, "Employee records (including inactive)"),
)


def _count(db: Session, model, *where) -> int:
    return db.scalar(select(func.count()).select_from(model).where(*where)) or 0


def _token(db: Session, counts: dict) -> str:
    """Fingerprint of everything a confirmation relies on. Any change since the preview alters it."""
    state = state_for(db)
    marks = {
        "revision": state.revision,
        "last_event": db.scalar(select(func.max(CalibrationEvent.id))),
        "last_audit": db.scalar(select(func.max(AccessAudit.id))),
        "counts": counts,
    }
    return sha256(json.dumps(marks, sort_keys=True, default=str).encode()).hexdigest()


def _changed(assessment: EmployeeAssessment) -> bool:
    source = (assessment.source.get("overall") or {}).get("value")
    return bool(assessment.moderated or assessment.rationale or assessment.calibrated_rating != source or assessment.review_required)


def clear_counts(db: Session) -> dict:
    assessments = list(db.scalars(select(EmployeeAssessment)))
    changed = [a for a in assessments if _changed(a)]
    with_assessment = {a.employee_id for a in assessments}
    # Older single-year records keep decisions on the employee row; count those without an assessment once.
    legacy = [e for e in db.scalars(select(Employee)) if e.employee_id not in with_assessment
              and (e.rationale or e.rating_overall_calibrated != e.rating_overall_current)]
    return {
        "records_restored": len(changed) + len(legacy),
        "ratings_restored": sum((a.calibrated_rating != (a.source.get("overall") or {}).get("value")) for a in changed)
                            + sum(e.rating_overall_calibrated != e.rating_overall_current for e in legacy),
        "rationales_cleared": sum(bool(a.rationale) for a in changed) + sum(bool(e.rationale) for e in legacy),
        "reasons_cleared": _count(db, ReviewDecision, ReviewDecision.rationale_reason != ""),
        "review_flags_cleared": sum(a.review_required for a in changed),
        "review_years": _count(db, ReviewCycle),
    }


def clear_preview(db: Session) -> dict:
    counts = clear_counts(db)
    locked = sorted(db.scalars(select(ReviewCycle.name).where(ReviewCycle.locked.is_(True))))
    kept = {
        "Uploaded PDP evidence and Workforce records": _count(db, EmployeeAssessment) + _count(db, WorkforceSnapshot),
        "Review-exclusion decisions": _count(db, ReviewDecision, ReviewDecision.excluded.is_not(None)),
        "Accounts (including calibration locks)": _count(db, AppUser),
        "Identity mappings": _count(db, EmployeeIdentity),
        "Saved views": _count(db, CalibrationSession),
        "Team and proxy grants": _count(db, TeamGrant),
        "Calibration history entries (a reversal is added for each record restored)": _count(db, CalibrationEvent),
    }
    return {"scope": "all_review_years", "counts": counts, "kept": kept, "locked_review_years": locked,
            "token": _token(db, counts)}


def _require(word: str, typed: str, token: str, current: str) -> None:
    if typed != word:
        raise HTTPException(422, f"Type {word} to confirm")
    if token != current:
        raise HTTPException(409, "Data changed since the preview. Review the preview again before confirming.")


def clear_calibrated_data(db: Session, actor: AppUser, confirmation: str, token: str) -> dict:
    lock_data(db)
    counts = clear_counts(db)
    _require(CLEAR_WORD, confirmation, token, _token(db, counts))
    if db.scalar(select(ReviewCycle.id).where(ReviewCycle.locked.is_(True)).limit(1)):
        raise HTTPException(409, "Unlock completed review years before clearing calibrated data.")
    for assessment in db.scalars(select(EmployeeAssessment)):
        if not _changed(assessment):
            continue
        source = (assessment.source.get("overall") or {}).get("value")
        if assessment.calibrated_rating != source or assessment.rationale or assessment.moderated:
            record_history(db, CalibrationEvent(employee_id=assessment.employee_id, cycle_id=assessment.cycle_id, actor_id=actor.id,
                from_rating=assessment.calibrated_rating, to_rating=source, rationale=CLEARED_RATIONALE),
                actor, kind="reversal", previous_rationale=assessment.rationale)
        assessment.calibrated_rating = source
        assessment.rationale = ""
        assessment.moderated = False
        assessment.review_required = False
    # Reasons go; exclusion decisions (excluded, exclusion_reason) are kept.
    db.execute(update(ReviewDecision).values(rationale_reason=""))
    db.execute(update(Employee).values(rating_overall_calibrated=Employee.rating_overall_current, rationale=""))
    bump_revision(db)
    db.add(AccessAudit(actor_id=actor.id, action="calibrated_data_cleared", target_id="organisation",
                       detail={"scope": "all_review_years", **counts}))
    return {"status": "cleared", "counts": counts}


def reset_counts(db: Session) -> dict:
    deletes = {label: _count(db, model) for model, label in RESET_DELETES}
    deletes["Review years"] = _count(db, ReviewCycle, *_kept_cycle_filter())
    deletes["Calibration history detail in the audit log"] = _count(db, AccessAudit, AccessAudit.action.in_(HISTORY_AUDIT_ACTIONS))
    return deletes


def _kept_cycle_filter():
    # The local prototype keeps its starter review year; company mode removes every review year.
    from .prototype import CYCLE_ID
    return (ReviewCycle.id != CYCLE_ID,) if settings.prototype_mode else ()


def reset_preview(db: Session) -> dict:
    deletes = reset_counts(db)
    kept = {
        "Sign-in accounts (roles, activation and calibration locks unchanged)": _count(db, AppUser),
        "Administrator accounts": _count(db, AppUser, AppUser.role == "administrator"),
        "Calibration-locked accounts": _count(db, AppUser, AppUser.calibration_locked.is_(True)),
        "Employee-to-Entra identity mappings (reconnect on a later upload)": _count(db, EmployeeIdentity),
        "Account employee links (reconnect on a later upload)": _count(db, AppUser, AppUser.employee_id.is_not(None)),
        "Published settings (About, Definitions, Theme, age and tenure bands)": _count(db, PublishedContent),
        "Other audit log entries, including this reset": _count(db, AccessAudit, AccessAudit.action.not_in(HISTORY_AUDIT_ACTIONS)),
    }
    return {"deletes": deletes, "records_to_delete": sum(deletes.values()), "kept": kept, "token": _token(db, deletes)}


def reset_data(db: Session, actor: AppUser, confirmation: str, token: str) -> dict:
    lock_data(db)
    deletes = reset_counts(db)
    _require(RESET_WORD, confirmation, token, _token(db, deletes))
    state = state_for(db)
    state.active_cycle_id = None
    db.execute(update(ReviewCycle).values(previous_cycle_id=None))
    db.flush()
    for model, _label in RESET_DELETES:
        db.execute(delete(model))
    db.execute(delete(ReviewCycle).where(*_kept_cycle_filter()))
    db.execute(delete(AccessAudit).where(AccessAudit.action.in_(HISTORY_AUDIT_ACTIONS)))
    # Accounts, roles, activation, calibration locks, identity mappings and account employee links are kept.
    bump_revision(db)
    db.add(AccessAudit(actor_id=actor.id, action="application_data_reset", target_id="organisation",
                       detail={"records_deleted": sum(deletes.values()), "accounts_retained": True, "identity_mappings_retained": True}))
    return {"status": "reset", "records_deleted": sum(deletes.values())}
