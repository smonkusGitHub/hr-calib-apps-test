"""Shared transactional intake for manual upload and future protected delivery adapters."""
import json
from datetime import datetime, timezone
from hashlib import sha256
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError

from .config import settings
from .imports import build_import_plan, display_name, workforce_email, WORKFORCE_FIELDS, DECIMAL_FIELDS
from .models import AccessAudit, AppDataState, CycleWorkforceSnapshot, Employee, EmployeeAssessment, ImportBatch, ReviewCycle, StagedImport, WorkforceSnapshot

WORKFORCE_KEEP = set(WORKFORCE_FIELDS.values()) | set(DECIMAL_FIELDS.values()) | {"start_date", "contract_end_date", "birth_date", "age"}


def serializable(value):
    return json.loads(json.dumps(value, default=str))


def state_for(db):
    state = db.get(AppDataState, 1)
    if not state:
        state = AppDataState(id=1, revision=0)
        db.add(state); db.flush()
    return state


def bump_revision(db):
    state_for(db)
    db.execute(update(AppDataState).where(AppDataState.id == 1).values(revision=AppDataState.revision + 1))


def lock_data(db):
    # PostgreSQL row lock; SQLite obtains its write lock via the no-op update.
    state_for(db)
    db.execute(update(AppDataState).where(AppDataState.id == 1).values(revision=AppDataState.revision))
    db.expire_all()


def payload(batch):
    return {"id": batch.id, "cycle_id": batch.cycle_id, "status": batch.status, "source": batch.source,
            "created_at": batch.created_at.isoformat() if batch.created_at else None, **batch.summary}


def stage_import(db, actor, workforce, pdp, *, cycle_name, excluded_ids=(), exclusion_reason="", source="manual_upload", filenames=None):
    if settings.deployment_profile == "company_azure":
        raise HTTPException(422, "Use the revised Excel/CSV upload for company data; legacy profile fields are not imported")
    try:
        plan = build_import_plan(workforce, pdp, cycle=cycle_name)
    except ValueError as error:
        raise HTTPException(422, str(error))
    unknown = set(plan.assessments) - set(plan.workforce)
    excluded = set(excluded_ids)
    if not excluded <= unknown:
        raise HTTPException(422, "Only PDP employees missing from Workforce may be excluded")
    if excluded and not exclusion_reason.strip():
        raise HTTPException(422, "Record the reason for excluding unmatched PDP employees")
    if excluded:
        plan.issues = [i for i in plan.issues if i["code"] != "pdp_employee_not_in_workforce"]
        for employee_id in excluded:
            plan.assessments.pop(employee_id)
        if unknown - excluded:
            plan.issue("error", "pdp_employee_not_in_workforce", len(unknown - excluded))
        plan.issue("warning", "pdp_excluded_by_administrator", len(excluded))
    cycle = db.scalar(select(ReviewCycle).where(ReviewCycle.name == plan.cycle))
    if not cycle:
        cycle = ReviewCycle(id=str(uuid4()), name=plan.cycle, locked=False)
        db.add(cycle); db.flush()
    if cycle.locked:
        raise HTTPException(409, "Review cycle is locked")
    fingerprint = sha256(json.dumps([cycle.id, plan.workforce_sha256, plan.pdp_sha256,
        sorted(excluded), exclusion_reason.strip()], separators=(",", ":")).encode()).hexdigest()
    existing = db.scalar(select(StagedImport).where(StagedImport.fingerprint == fingerprint))
    state = state_for(db)
    current_ids = set(db.scalars(select(Employee.employee_id).where(Employee.active.is_(True))))
    population = {"incoming": len(plan.workforce), "new": len(set(plan.workforce) - current_ids),
                  "absent_from_workforce": len(current_ids - set(plan.workforce))}
    if existing:
        old = db.get(ImportBatch, existing.batch_id)
        if old.status == "validated" and existing.baseline_revision != state.revision:
            existing.baseline_revision = state.revision
            old.summary = {**old.summary, "baseline_revision": state.revision, "population": population}
            db.commit()
        return {**payload(old), "duplicate": True}
    summary = {"validation": plan.summary(), "unmatched_pdp_ids": sorted(unknown), "excluded_pdp_ids": sorted(excluded),
        "exclusion_reason": exclusion_reason.strip(), "baseline_revision": state.revision,
        "population": population}
    if filenames:
        summary["filenames"] = {key: name.replace("\\", "/").split("/")[-1] for key, name in filenames.items() if name}
    batch = ImportBatch(id=str(uuid4()), cycle_id=cycle.id, source=source, actor_id=actor.id,
        workforce_sha256=plan.workforce_sha256, pdp_sha256=plan.pdp_sha256,
        status="validated" if plan.summary()["valid"] else "rejected", summary=summary)
    db.add(batch); db.flush()
    minimised = {employee_id: {key: val for key, val in record.items() if key in WORKFORCE_KEEP}
                for employee_id, record in plan.workforce.items()}
    db.add(StagedImport(batch_id=batch.id, fingerprint=fingerprint, baseline_revision=state.revision,
        data=serializable({"workforce": minimised, "assessments": plan.assessments}) if batch.status == "validated" else None))
    db.add(AccessAudit(actor_id=actor.id, action="import_staged", target_id=batch.id,
        detail={"source": source, "status": batch.status, "excluded_pdp_count": len(excluded)}))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Another request staged the same batch; preview again")
    return {**payload(batch), "duplicate": False}


def commit_import(db, actor, batch_id, *, activate=True, _group=False):
    if settings.deployment_profile == "company_azure" and not _group:
        raise HTTPException(422, "Use the revised multi-year upload for company data")
    state = state_for(db)
    batch = db.get(ImportBatch, batch_id)
    staged = db.get(StagedImport, batch_id)
    if not batch or not staged:
        raise HTTPException(404, "Import batch not found")
    if batch.summary.get("run_id") and not _group:
        raise HTTPException(409, "Load this multi-year upload as one import run")
    if batch.status == "committed":
        return {**payload(batch), "duplicate": True}
    if batch.status != "validated" or not staged.data:
        raise HTTPException(409, "Only a validated batch can be committed")
    # Serialize commits and reject a preview made against an older population.
    if not _group:
        acquired = db.execute(update(AppDataState).where(AppDataState.id == 1,
            AppDataState.revision == staged.baseline_revision).values(revision=AppDataState.revision + 1))
        if acquired.rowcount != 1:
            raise HTTPException(409, "Data changed after preview; preview the files again")
    cycle = db.scalar(select(ReviewCycle).where(ReviewCycle.id == batch.cycle_id).execution_options(populate_existing=True))
    if cycle.locked:
        raise HTTPException(409, "Review cycle is locked")
    acquired = db.execute(update(ImportBatch).where(ImportBatch.id == batch.id,
        ImportBatch.status == "validated").values(status="committing"))
    if acquired.rowcount != 1:
        raise HTTPException(409, "Batch is already being processed")
    review = []
    incoming = staged.data["workforce"]
    update_workforce = batch.summary.get("workforce_uploaded", True)
    replace_pdp = batch.summary.get("pdp_uploaded", True)
    if activate and update_workforce:
        db.execute(update(Employee).values(active=False))
    for employee_id, record in incoming.items():
        employee = db.get(Employee, employee_id)
        if not employee:
            employee = Employee(employee_id=employee_id, employee_name=display_name(record["first_name"], record["last_name"]),
                position_title=record["position_title"] or "Not supplied", position_level=record["position_level"] or "Not supplied",
                department=record["department"] or "Not supplied", reports_to=record["manager_name"] or "No manager",
                employment_status=record["employment_status"] or "Not supplied", tenure_years=None, age=None, gender=None,
                rating_overall_last_year=None, rationale="", active=activate and update_workforce)
            db.add(employee); db.flush()
        if activate and update_workforce:
            employee.active = True
            employee.employee_name = display_name(record["first_name"], record["last_name"])
            employee.position_title = record["position_title"] or "Not supplied"
            employee.position_level = record["position_level"] or "Not supplied"
            employee.department = record["department"] or "Not supplied"
            employee.manager_employee_id = record["manager_employee_id"]
            employee.reports_to = record["manager_name"] or "No manager"
            employee.employment_status = record["employment_status"] or "Not supplied"
            employee.age = record.get("age")
            employee.gender = record.get("gender")
            employee.email = workforce_email(record)
            # The latest extract is authoritative: no OLT column, or a blank value, means not OLT.
            employee.olt = bool(record.get("olt"))
            employee.rating_overall_last_year = None
            snap = db.get(WorkforceSnapshot, employee_id)
            if not snap:
                snap = WorkforceSnapshot(employee_id=employee_id, data=record, batch_id=batch.id); db.add(snap)
            snap.data = record; snap.batch_id = batch.id
        source = staged.data["assessments"].get(employee_id,
            {"overall": {"value": None, "status": "missing"}, "calculated": None, "goals": []})
        from .pdp_source import compact_source
        source = compact_source(source)
        assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id == employee_id,
            EmployeeAssessment.cycle_id == cycle.id).with_for_update())
        if not assessment:
            assessment = EmployeeAssessment(id=str(uuid4()), employee_id=employee_id, cycle_id=cycle.id,
                source=source, calibrated_rating=source["overall"]["value"], rationale="", moderated=False,
                review_required=False, batch_id=batch.id)
            db.add(assessment)
        elif replace_pdp and assessment.source != source:
            # Preserve decisions even when goals/comments change without a rating change.
            assessment.review_required = True
            review.append(employee_id)
            assessment.source = source
            if not assessment.moderated and not assessment.rationale:
                assessment.calibrated_rating = source["overall"]["value"]
        if replace_pdp:
            assessment.batch_id = batch.id
        source = assessment.source
        if activate:
            employee.rating_overall_current = source["overall"]["value"]
            employee.rating_overall_calibrated = assessment.calibrated_rating
            employee.rationale = assessment.rationale
    # Retain the same minimised fields for historical as well as active uploads.
    db.execute(delete(CycleWorkforceSnapshot).where(CycleWorkforceSnapshot.cycle_id == cycle.id))
    db.add_all(CycleWorkforceSnapshot(cycle_id=cycle.id, employee_id=employee_id,
        data=record, batch_id=batch.id) for employee_id, record in incoming.items())
    if activate and (replace_pdp or not state.active_cycle_id):
        state.active_cycle_id = cycle.id
    batch.status = "committed"
    batch.summary = {**batch.summary, "review_required": review, "activated": activate,
                     "committed_at": datetime.now(timezone.utc).isoformat()}
    staged.data = None  # Remove the staging copy after persistence; retain hashes/summary.
    db.add(AccessAudit(actor_id=actor.id, action="import_committed", target_id=batch.id,
        detail={"cycle_id": cycle.id, "review_count": len(review), "activated": activate,
                "calibration_policy": "preserve"}))
    if _group:
        db.flush()
    else:
        db.commit()
    return {**payload(batch), "duplicate": False}
