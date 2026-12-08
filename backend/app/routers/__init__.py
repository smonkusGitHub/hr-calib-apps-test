import logging
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..database import get_db
from ..models import AppUser, CalibrationEvent, CalibrationSession, Employee, SessionExclusion, PrototypeAssessment
from ..config import settings
from ..auth import require_user
from ..logging_config import get_logger, log_event
from ..access import require_calibration_unlocked, structural_ancestor_ids, visible_employee_ids
from ..schemas import CalibrationUpdate, ComparisonGroupsOut, EmployeeOut, MovementSummary
from ..seed import employee_to_payload
from .. import movement as movement_mod
from ..assessment_data import selected_cycle, assessment_for, imported_payload, display_context
from ..import_service import lock_data
from ..models import ReviewDecision, AccessAudit
from ..calibration_history import record_history, history_payload
from ..review_rules import REASONS, RATIONALE_REASONS
from pydantic import BaseModel

router = APIRouter(prefix="/api")
logger = get_logger("employees")


def _load_employees(db: Session, user: AppUser, session_id: str | None = None) -> list[Employee]:
    allowed = visible_employee_ids(db, user, session_id)
    return list(
        db.scalars(
            select(Employee)
            .where(Employee.employee_id.in_(allowed))
            .options(selectinload(Employee.objectives))
            .order_by(Employee.employee_id)
        ).all()
    )


@router.get("/curve/benchmarks")
def curve_benchmarks(dimension: Literal["department", "function", "depth", "team", "location", "gender", "age_band", "tenure", "position_level", "employment_category", "employment_status"] = "department",
                     cycle_id: str | None = None, session_id: str | None = None,
                     user: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    from ..curve_benchmarks import benchmark_groups, MINIMUM_RATED
    if not user.active:
        raise HTTPException(403, "Account is inactive")
    # Validate session membership while intentionally keeping the benchmark independent of team scope.
    visible_employee_ids(db, user, session_id)
    cycle = _cycle_context(db, session_id, cycle_id)
    return {"review_year": cycle.name if cycle else None, "dimension": dimension,
            "minimum_rated": MINIMUM_RATED, "groups": benchmark_groups(db, cycle, dimension)}


@router.get("/employees", response_model=list[EmployeeOut])
def list_employees(session_id: str | None = None, cycle_id: str | None = None, summary: bool = False, user: AppUser = Depends(require_user),
                   db: Session = Depends(get_db)) -> list[dict]:
    employees = _load_employees(db, user, session_id)
    cycle = _cycle_context(db, session_id, cycle_id)
    redactions = _session_redactions(db, session_id)
    writable = visible_employee_ids(db, user, session_id, write=True)
    context = display_context(db, [e.employee_id for e in employees], cycle.id if cycle else None, include_evidence=not summary)
    context["structure_ids"] = structural_ancestor_ids(db, user, session_id)
    return [_payload(db, user, emp, session_id, redactions, cycle.id if cycle else None, writable, context) for emp in employees]


@router.get("/comparison-groups", response_model=ComparisonGroupsOut)
def comparison_groups(session_id: str | None = Query(default=None, max_length=36), root: str | None = Query(default=None, max_length=32),
                      user: AppUser = Depends(require_user), db: Session = Depends(get_db)) -> dict:
    """Direct-report columns for Comparison and Dashboard, from authorised hierarchy metadata."""
    from ..comparison_groups import comparison_groups as build_groups
    return build_groups(db, user, session_id, root)


def _cycle_context(db, session_id, cycle_id, write=False):
    if session_id:
        session = db.get(CalibrationSession, session_id)
        if session and session.cycle_id:
            if cycle_id and cycle_id != session.cycle_id:
                raise HTTPException(409, "Session belongs to a different review cycle")
            cycle_id = session.cycle_id
    cycle = selected_cycle(db, cycle_id)
    if write and cycle and cycle.locked:
        raise HTTPException(409, "Review cycle is locked")
    return cycle


def _session_redactions(db, session_id):
    if not session_id:
        return set(), set()
    hidden = set(db.scalars(select(SessionExclusion.employee_id).where(SessionExclusion.session_id == session_id)))
    hidden_names = set(db.scalars(select(Employee.employee_name).where(Employee.employee_id.in_(hidden))))
    return hidden, hidden_names


def _payload(db, user, emp, session_id=None, redactions=None, cycle_id=None, writable=None, context=None):
    try:
        return _build_payload(db, user, emp, session_id, redactions, cycle_id, writable, context)
    except Exception as exc:
        # Identify the failing row without logging any name or other personal data, then let it 500.
        log_event(logger, logging.ERROR, "employee_payload_failed", employee_id=emp.employee_id, error_type=type(exc).__name__)
        raise


def _build_payload(db, user, emp, session_id=None, redactions=None, cycle_id=None, writable=None, context=None):
    payload = employee_to_payload(emp)
    if settings.prototype_mode:
        assessment = context["prototype"].get(emp.employee_id) if context is not None else db.get(PrototypeAssessment, emp.employee_id)
        if assessment:
            data = assessment.data
            payload.update({key: data.get(key) for key in ["function", "team", "location", "employment_category", "fte"]})
            payload["review_cycle"] = data["cycle"]
            for objective, goal in zip(payload["objectives"], data["goals"]):
                objective.update(metric=goal["metric"], category=goal["category"], weight=goal["weight"],
                                 self_rating=goal["self_rating"]["value"], self_comment=goal["comments"][0]["employee_comment"])
    payload = imported_payload(db, emp, payload, cycle_id, context=context)
    from ..category_bands import read_bands, band_label
    bands = context["bands"] if context and "bands" in context else read_bands(db)
    parents = context["parents"] if context is not None else dict(db.execute(select(Employee.employee_id, Employee.manager_employee_id)).all())
    # Structural IDs only: a saved view's hidden people and its root stay traversable (never their records).
    allowed = context.get("structure_ids", context["visible_ids"]) if context is not None else structural_ancestor_ids(db, user, session_id)
    ancestors, seen, parent = [], {emp.employee_id}, emp.manager_employee_id
    while parent in parents and parent not in seen:
        seen.add(parent)
        if parent in allowed:
            ancestors.append(parent)
        parent = parents[parent]
    payload["ancestor_ids"] = ancestors
    payload["age_band"] = band_label(payload.get("age"), bands["age"])
    payload["tenure_band"] = band_label(payload.get("tenure_years"), bands["tenure"])
    cycle = context["cycle"] if context is not None else selected_cycle(db, cycle_id)
    writable = writable if writable is not None else visible_employee_ids(db, user, session_id, write=True)
    payload["can_calibrate"] = emp.employee_id in writable and not (cycle and cycle.locked)
    payload["can_manage_review"] = payload["can_calibrate"]
    has_assessment = (emp.employee_id, cycle.id) in context["assessments"] if cycle and context is not None else assessment_for(db, emp.employee_id, cycle.id) if cycle else None
    if cycle and not has_assessment:
        payload["can_calibrate"] = False
    if session_id:
        # A hidden manager stays in Reports to: saved views hide assessments, not reporting relationships.
        hidden, hidden_names = redactions if redactions is not None else _session_redactions(db, session_id)
        if payload["dotted_line_to"] in hidden_names:
            payload["dotted_line_to"] = None
    payload["evidence_loaded"] = context is None or context.get("include_evidence", True)
    if not payload["evidence_loaded"]:
        payload["objectives"] = []
        for key in ("overall_summary_comments", "comments_values", "comments_team_leadership", "self_overall", "self_values", "self_team"):
            payload[key] = None
    return payload


def _employee(db, user, employee_id, session_id=None, *, write=False):
    if write:
        require_calibration_unlocked(user)   # a clear 403, not "not found", for rating/rationale/eligibility/revert
    if employee_id not in visible_employee_ids(db, user, session_id, write=write):
        raise HTTPException(status_code=404, detail="Employee not found")
    emp = db.scalar(select(Employee).options(selectinload(Employee.objectives)).where(Employee.employee_id == employee_id))
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    return emp


@router.get("/employees/{employee_id}", response_model=EmployeeOut)
def get_employee(employee_id: str, session_id: str | None = None, cycle_id: str | None = None, user: AppUser = Depends(require_user),
                 db: Session = Depends(get_db)) -> dict:
    emp = _employee(db, user, employee_id, session_id)
    cycle = _cycle_context(db, session_id, cycle_id)
    return _payload(db, user, emp, session_id, cycle_id=cycle.id if cycle else None)


@router.get("/employees/{employee_id}/calibration-history")
def employee_history(employee_id: str, session_id: str | None = None, cycle_id: str | None = None,
                     previous_year: bool = False, user: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    _employee(db, user, employee_id, session_id)
    cycle = _cycle_context(db, session_id, cycle_id)
    if previous_year:
        if not cycle or not cycle.previous_cycle_id:
            return {"change_count": 0, "decisions": []}
        return history_payload(db, employee_id, cycle.previous_cycle_id)
    return history_payload(db, employee_id, cycle.id if cycle else None)


@router.patch("/employees/{employee_id}/calibration", response_model=EmployeeOut)
def update_calibration(employee_id: str, body: CalibrationUpdate, session_id: str | None = None,
                       cycle_id: str | None = None,
                       user: AppUser = Depends(require_user), db: Session = Depends(get_db)) -> dict:
    lock_data(db)
    emp = _employee(db, user, employee_id, session_id, write=True)
    cycle = _cycle_context(db, session_id, cycle_id, write=True)
    assessment = assessment_for(db, employee_id, cycle.id) if cycle else None
    if cycle and not assessment:
        raise HTTPException(409, "No assessment has been loaded for this review cycle")
    target = assessment or emp
    if body.calibrated_rating is not None and body.calibrated_rating not in {1, 2, 3, 4, 5}:
        raise HTTPException(status_code=422, detail="Rating must be 1-5 or null")

    if body.include_in_review:
        if not cycle:
            raise HTTPException(409, "Choose a review cycle before restoring review eligibility")
        decision = db.get(ReviewDecision, (cycle.id, employee_id))
        if decision is None:
            decision = ReviewDecision(cycle_id=cycle.id, employee_id=employee_id)
            db.add(decision)
        decision.excluded = False
        decision.exclusion_reason = ""
        db.add(AccessAudit(actor_id=user.id, action="review_eligibility", target_id=employee_id,
            detail={"cycle_id": cycle.id, "excluded": False, "via": "rating_move"}))

    previous = assessment.calibrated_rating if assessment else emp.rating_overall_calibrated
    previous_rationale = target.rationale or ""
    previous_reason = (db.get(ReviewDecision, (cycle.id, employee_id)).rationale_reason if cycle and db.get(ReviewDecision, (cycle.id, employee_id)) else "")
    if "calibrated_rating" in body.model_fields_set:
        if assessment:
            assessment.calibrated_rating = body.calibrated_rating
        else:
            emp.rating_overall_calibrated = body.calibrated_rating
    if body.rationale is not None:
        target.rationale = body.rationale
    if body.rationale_reason is not None:
        if not cycle or body.rationale_reason not in RATIONALE_REASONS:
            raise HTTPException(422, "Choose a valid rationale reason for a review cycle")
        decision = db.get(ReviewDecision, (cycle.id, employee_id))
        if decision is None:
            decision = ReviewDecision(cycle_id=cycle.id, employee_id=employee_id)
            db.add(decision)
        db.add(AccessAudit(actor_id=user.id, action="rationale_reason", target_id=employee_id,
            detail={"cycle_id": cycle.id, "reason": body.rationale_reason}))
        decision.rationale_reason = body.rationale_reason
    rating = assessment.calibrated_rating if assessment else emp.rating_overall_calibrated
    if assessment:
        assessment.moderated = True
        assessment.review_required = False
    reason = body.rationale_reason if body.rationale_reason is not None else previous_reason
    if previous != rating or previous_rationale != (target.rationale or "") or reason != previous_reason:
        record_history(db, CalibrationEvent(employee_id=emp.employee_id, from_rating=previous,
            to_rating=rating, rationale=target.rationale or "", actor_id=user.id,
            session_id=session_id, cycle_id=cycle.id if cycle else None), user,
            kind="rating" if previous != rating else "rationale", reason=reason, previous_rationale=previous_rationale)
    db.commit()
    db.refresh(emp)
    return _payload(db, user, emp, session_id, cycle_id=cycle.id if cycle else None)


class EligibilityBody(BaseModel):
    excluded: bool
    reason: str = "New hire"


@router.put("/employees/{employee_id}/eligibility", response_model=EmployeeOut)
def set_eligibility(employee_id: str, body: EligibilityBody, session_id: str | None = None,
                    cycle_id: str | None = None, user: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    lock_data(db)
    emp = _employee(db, user, employee_id, session_id, write=True)
    cycle = _cycle_context(db, session_id, cycle_id, write=True)
    if not cycle:
        raise HTTPException(409, "Choose a review cycle before changing eligibility")
    if body.reason not in REASONS:
        raise HTTPException(422, "Choose a valid exclusion reason")
    decision = db.get(ReviewDecision, (cycle.id, employee_id))
    if decision is None:
        decision = ReviewDecision(cycle_id=cycle.id, employee_id=employee_id)
        db.add(decision)
    decision.excluded = body.excluded
    decision.exclusion_reason = body.reason if body.excluded else ""
    db.add(AccessAudit(actor_id=user.id, action="review_eligibility", target_id=employee_id,
        detail={"cycle_id": cycle.id, **body.model_dump()}))
    db.commit()
    return _payload(db, user, emp, session_id, cycle_id=cycle.id)


@router.post("/employees/{employee_id}/revert", response_model=EmployeeOut)
def revert_calibration(employee_id: str, session_id: str | None = None, user: AppUser = Depends(require_user),
                       db: Session = Depends(get_db), cycle_id: str | None = None) -> dict:
    lock_data(db)
    emp = _employee(db, user, employee_id, session_id, write=True)
    cycle = _cycle_context(db, session_id, cycle_id, write=True)
    assessment = assessment_for(db, employee_id, cycle.id) if cycle else None
    if cycle and not assessment:
        raise HTTPException(409, "No assessment has been loaded for this review cycle")
    if cycle:
        decision = db.get(ReviewDecision, (cycle.id, employee_id))
        if decision:
            decision.rationale_reason = ""
    if assessment:
        previous, previous_rationale = assessment.calibrated_rating, assessment.rationale
        assessment.calibrated_rating = assessment.source["overall"]["value"]
        assessment.rationale = ""
        assessment.moderated = False
        assessment.review_required = False
        if previous != assessment.calibrated_rating or previous_rationale:
            record_history(db, CalibrationEvent(employee_id=employee_id, from_rating=previous,
                to_rating=assessment.calibrated_rating, rationale="", actor_id=user.id,
                session_id=session_id, cycle_id=cycle.id), user, kind="reversal", previous_rationale=previous_rationale)
        db.commit()
        return _payload(db, user, emp, session_id, cycle_id=cycle.id)
    previous = emp.rating_overall_calibrated
    previous_rationale = emp.rationale
    emp.rating_overall_calibrated = emp.rating_overall_current
    emp.rationale = ""
    if previous != emp.rating_overall_calibrated or previous_rationale:
        record_history(db, CalibrationEvent(employee_id=employee_id, from_rating=previous,
            to_rating=emp.rating_overall_calibrated, rationale="", actor_id=user.id,
            session_id=session_id), user, kind="reversal", previous_rationale=previous_rationale)
    db.commit()
    db.refresh(emp)
    return _payload(db, user, emp, session_id)


@router.get("/metrics/movement", response_model=MovementSummary)
def movement_metrics(session_id: str | None = None, cycle_id: str | None = None, user: AppUser = Depends(require_user),
                     db: Session = Depends(get_db)) -> dict:
    employees = _load_employees(db, user, session_id)
    cycle = _cycle_context(db, session_id, cycle_id)
    context = display_context(db, [e.employee_id for e in employees], cycle.id if cycle else None)
    data = [imported_payload(db, e, employee_to_payload(e), cycle.id if cycle else None, context=context) for e in employees]
    pairs = [{"ly": e.get("rating_last_year_category"), "cy": e["rating_overall_calibrated"], "excluded": e.get("review_excluded", False)} for e in data]
    return movement_mod.summarize_movement(pairs)
