"""Synthetic-only demonstration routes; return 404 unless explicitly enabled."""
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..auth import require_admin
from ..database import get_db
from ..imports import build_import_plan
from ..models import AccessAudit, AppUser, CalibrationEvent, Employee, ImportBatch, PrototypeAssessment, TeamGrant
from ..prototype import CYCLE_ID, CYCLE_NAME, PROFILES, fixture, issue_token, recognized_pair, snapshot, validate_mode
from ..models import AppDataState
from .access import audit

router = APIRouter(prefix="/api/prototype", dependencies=[Depends(validate_mode)])


class Persona(BaseModel):
    profile_id: str


class Upload(BaseModel):
    workforce_csv: str = Field(max_length=100_000)
    pdp_csv: str = Field(max_length=100_000)


class TestMapping(BaseModel):
    profile_id: Literal["demo-finance-manager", "demo-member-manager", "demo-hr-partner"]
    employee_id: str




@router.get("/profiles")
def profiles(db: Session = Depends(get_db)):
    from ..access import visible_employee_ids, hierarchy_metrics
    metrics = hierarchy_metrics(db)
    result = []
    for profile in PROFILES:
        user = db.get(AppUser, profile["id"])
        employee = db.get(Employee, user.employee_id) if user and user.employee_id else None
        count = len(visible_employee_ids(db, user)) if user else 0
        result.append({**profile, "employee_id": user.employee_id if user else profile["employee_id"],
            "name": employee.employee_name if employee and employee.active else ("Administrator" if profile["role"] == "administrator" else profile["name"]),
            "employee_count": count,
            "reporting_levels": metrics.get(user.employee_id, {}).get("reporting_levels", 0) if user and user.role == "manager" else 0,
            "department": employee.department if employee and employee.active else "",
            "description": f"{count} authorised employees. " + ("Own record excluded." if profile["role"] != "administrator" else "Organisation-wide access.")})
    return result


@router.put("/persona-mapping")
def map_test_persona(body: TestMapping, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..access import descendants
    from ..import_service import lock_data, bump_revision
    lock_data(db)
    employee = db.get(Employee, body.employee_id)
    if not employee or not employee.active:
        raise HTTPException(422, "Choose an active test employee")
    if body.profile_id != "demo-hr-partner" and not descendants(db, body.employee_id):
        raise HTTPException(422, "Choose a manager with descendants")
    user = db.get(AppUser, body.profile_id)
    user.employee_id = employee.employee_id
    bump_revision(db)
    audit(db, actor, "test_persona_mapping", user.id, {"employee_id": employee.employee_id})
    db.commit()
    return {"status": "mapped"}


@router.post("/login")
def login(body: Persona):
    return {"access_token": issue_token(body.profile_id), "authentication": "simulated"}


@router.get("/samples/{kind}")
def sample(kind: Literal["workforce", "pdp"], variant: Literal["base", "refresh", "invalid"] = "base",
           actor: AppUser = Depends(require_admin)):
    workforce, pdp = fixture(variant)
    return Response(workforce if kind == "workforce" else pdp, media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="synthetic-{variant}-{kind}.csv"'})






def stage(db, actor, workforce, pdp, source):
    variant = recognized_pair(workforce, pdp)
    state = db.get(AppDataState, 1)
    if state and state.active_cycle_id:
        raise HTTPException(409, "Use Extract loader and years for cycle-based imports")
    plan = build_import_plan(workforce, pdp, cycle=CYCLE_NAME)
    changes = [{"employee_id": employee_id, "previous": db.get(Employee, employee_id).rating_overall_current,
                "incoming": assessment["overall"]["value"]}
               for employee_id, assessment in plan.assessments.items()
               if db.get(Employee, employee_id) and db.get(Employee, employee_id).rating_overall_current != assessment["overall"]["value"]]
    status = "validated" if plan.summary()["valid"] else "rejected"
    batch = ImportBatch(id=str(uuid4()), cycle_id=CYCLE_ID, source=source, workforce_sha256=plan.workforce_sha256,
                        pdp_sha256=plan.pdp_sha256, status=status, actor_id=actor.id,
                        summary={"variant": variant, "validation": plan.summary(), "changes": changes})
    db.add(batch)
    audit(db, actor, "prototype_batch_staged", batch.id, {"source": source, "status": status})
    db.commit()
    return {"id": batch.id, "status": status, "source": source, **batch.summary,
            "delivery": "simulated local Blob arrival" if source == "simulated_blob" else "local synthetic upload"}


@router.post("/imports/preview")
async def preview(request: Request, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > 250_000:
            raise HTTPException(413, "Sample upload exceeds the prototype limit")
    try:
        body = Upload.model_validate_json(data)
    except ValidationError:
        raise HTTPException(422, "Upload the two generated synthetic CSV samples")
    return stage(db, actor, body.workforce_csv.encode(), body.pdp_csv.encode(), "manual_upload")


@router.post("/imports/blob-arrival")
def blob_arrival(variant: Literal["base", "refresh", "invalid"] = "refresh",
                 actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    return stage(db, actor, *fixture(variant), "simulated_blob")


@router.post("/imports/{batch_id}/commit")
def commit(batch_id: str, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    batch = db.get(ImportBatch, batch_id)
    if not batch or batch.cycle_id != CYCLE_ID:
        raise HTTPException(404, "Synthetic batch not found")
    if batch.status == "committed":
        return {"status": "committed", "idempotent": True, "review_required": batch.summary.get("review_required", [])}
    state = db.get(AppDataState, 1)
    if state and state.active_cycle_id:
        raise HTTPException(409, "Use Extract loader and years for cycle-based imports")
    if batch.status != "validated":
        raise HTTPException(409, "Resolve validation errors before committing")
    acquired = db.execute(update(ImportBatch).where(ImportBatch.id == batch_id, ImportBatch.status == "validated")
                          .values(status="committing"))
    if acquired.rowcount != 1:
        raise HTTPException(409, "Batch is already being processed")
    plan = build_import_plan(*fixture(batch.summary["variant"]), cycle=CYCLE_NAME)
    review_required = []
    for employee_id, assessment in plan.assessments.items():
        employee = db.get(Employee, employee_id)
        source = plan.workforce[employee_id]
        incoming = assessment["overall"]["value"]
        if employee.rating_overall_current != incoming:
            review_required.append(employee_id)
        employee.rating_overall_current = incoming
        # Preserve calibrated rating and rationale, even when incoming source ratings change.
        employee.department = source["department"]
        employee.position_title = source["position_title"]
        employee.manager_employee_id = source["manager_employee_id"]
        employee.reports_to = source["manager_name"] or "No manager"
        for objective, goal in zip(sorted(employee.objectives, key=lambda o: o.sort_order), assessment["goals"]):
            objective.objective_name = goal["name"]
            objective.rating = goal["official_rating"]["value"]
            objective.comments = goal["comments"][0]["manager_comment"]
        db.get(PrototypeAssessment, employee_id).data = snapshot(source, assessment)
    batch.status = "committed"
    batch.summary = {**batch.summary, "review_required": review_required}
    audit(db, actor, "prototype_batch_committed", batch.id, {"source": batch.source, "review_required": len(review_required)})
    db.commit()
    return {"status": "committed", "idempotent": False, "review_required": review_required,
            "message": "Synthetic source updated. Calibrated ratings and rationales were retained."}


@router.get("/grants")
def grants(actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    return [{"manager_employee_id": grant.manager_employee_id, "can_calibrate": grant.can_calibrate}
            for grant in db.scalars(select(TeamGrant).where(TeamGrant.user_id == "demo-hr-partner"))]


@router.get("/audit")
def audit_view(actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..models import ReviewCycle
    names = {p["id"]: p["name"] for p in PROFILES}
    people = {e.employee_id: e.employee_name for e in db.scalars(select(Employee))}
    accounts = {u.id: people.get(u.employee_id) or names.get(u.id) or ("Administrator" if u.role == "administrator" else "Account holder") for u in db.scalars(select(AppUser))}
    years = {c.id:c.name for c in db.scalars(select(ReviewCycle))}
    audits = db.scalars(select(AccessAudit).order_by(AccessAudit.id.desc())).all()
    metadata = {row.detail["event_id"]: row.detail for row in reversed(audits) if row.action == "calibration_history" and "event_id" in row.detail}
    events = db.scalars(select(CalibrationEvent).order_by(CalibrationEvent.created_at.desc(), CalibrationEvent.id.desc())).all()
    def matched_reason(event):
        return next((a for a in audits if a.action == "rationale_reason" and a.target_id == event.employee_id and a.actor_id == event.actor_id and a.created_at == event.created_at and a.detail.get("cycle_id") == event.cycle_id), None)
    paired = {a.id for e in events if (a := matched_reason(e))}
    entries=[]
    for row in [a for a in audits if a.action != "calibration_history" and a.id not in paired]:
        detail={**row.detail}
        if detail.get("cycle_id"):
            detail["review_year"]=years.get(detail["cycle_id"],"Not recorded")
        if row.target_id in people:
            detail["employee"]=people[row.target_id]
        for key in ("manager_employee_id", "employee_id"):
            if key in detail: detail["manager" if key.startswith("manager") else "employee"]=people.get(detail[key],"Not recorded")
        entries.append({"actor":accounts.get(row.actor_id,"Earlier account"),"action":row.action,"target":row.target_id,
            "target_label": people.get(row.target_id) or years.get(row.target_id) or ("Definitions" if row.target_id == "definitions" else "About" if row.target_id == "about" else "Theme & colours" if row.target_id == "theme" else "Organisation settings"),
            "created_at":row.created_at.isoformat()+("Z" if row.created_at.tzinfo is None else ""),"detail":detail})
    for row in events:
        info=metadata.get(row.id,{})
        reason=matched_reason(row)
        action="calibration_reversed" if info.get("kind")=="reversal" else "rationale_updated" if info.get("kind")=="rationale" or row.from_rating==row.to_rating else "calibration_changed"
        entries.append({"actor":info.get("actor_name") or accounts.get(row.actor_id,"Earlier account"),"action":action,"target":row.employee_id,
            "target_label":people.get(row.employee_id,"Employee"),"created_at":row.created_at.isoformat()+("Z" if row.created_at.tzinfo is None else ""),"actor_id":row.actor_id,
            "detail":{"employee":people.get(row.employee_id,"Employee"),"review_year":years.get(row.cycle_id,"Not recorded"),
                "role_at_time":info.get("actor_role","Not recorded"),"previous_rating":row.from_rating,"new_rating":row.to_rating,
                "reason":info.get("reason") or (reason.detail.get("reason", "") if reason else ""),"rationale":row.rationale,
                "previous_rationale":info.get("previous_rationale","Not recorded"),"retained_rationale":info.get("retained_rationale",False)}})
    return sorted(entries,key=lambda row:row["created_at"],reverse=True)
