import json
import base64
import binascii
from decimal import Decimal
from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from ..auth import require_admin, require_user
from ..database import get_db
from ..models import AppUser, ImportBatch, ReviewCycle, StagedImport, AccessAudit, EmployeeAssessment
from ..config import settings
from ..logging_config import import_event
from ..import_service import stage_import, commit_import, payload, state_for, lock_data, bump_revision

router = APIRouter(prefix="/api")


class Pair(BaseModel):
    workforce_csv: str = Field(max_length=26_000_000)
    pdp_csv: str = Field(max_length=26_000_000)
    cycle: str = Field(min_length=1, max_length=100)
    excluded_pdp_ids: list[str] = Field(default_factory=list, max_length=2000)
    exclusion_reason: str = Field(default="", max_length=1000)
    workforce_filename: str | None = Field(default=None, max_length=255)
    pdp_filename: str | None = Field(default=None, max_length=255)


class Commit(BaseModel):
    activate: bool = True


class ExtractFile(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    data_base64: str = Field(max_length=35_000_000)
    sheet: str | None = Field(default=None, max_length=100)

    def decoded(self):
        try:
            data = base64.b64decode(self.data_base64, validate=True)
        except (ValueError, binascii.Error):
            raise HTTPException(422, "Invalid extract encoding") from None
        return {"name": self.name, "sheet": self.sheet, "data": data}


class ReviewFile(ExtractFile):
    year: str = Field(pattern=r"^\d{4}$")
    # No weight format field: the goal weight style is detected from the file (weights.py).
    round_overall: bool = False


class RevisedUpload(BaseModel):
    workforce: ExtractFile | None = None
    years: list[ReviewFile] = Field(default_factory=list, max_length=10)
    current_year: str = Field(pattern=r"^\d{4}$")
    comparison_year: str | None = Field(default=None, pattern=r"^\d{4}$")
    preserve_comparison: bool = False
    calibration_policy: Literal["preserve"] = "preserve"


class RunCommit(BaseModel):
    acknowledge_warnings: bool = False


@router.post("/import-runs/preview")
async def revised_preview(request: Request, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..import_runs import stage_run
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > 80_000_000:
            raise HTTPException(413, "Upload exceeds the combined file limit")
        content.extend(chunk)
    try:
        upload = RevisedUpload.model_validate_json(content)
    except ValueError:
        raise HTTPException(422, "Choose a Workforce file or PDP files with a review year") from None
    years = [{**f.decoded(), "year": f.year, "round_overall": f.round_overall} for f in upload.years]
    workforce = upload.workforce.decoded() if upload.workforce else None
    if (len(workforce["data"]) if workforce else 0) + sum(len(y["data"]) for y in years) > 50 * 1024 * 1024:
        raise HTTPException(413, "Keep the combined upload below 50 MB")
    with import_event("import_run_preview", upload_bytes=len(content), pdp_years=len(years)) as outcome:
        outcome.update(await run_in_threadpool(stage_run, db, actor, workforce, years,
                                               current_year=upload.current_year, comparison_year=upload.comparison_year,
                                               preserve_comparison=upload.preserve_comparison,
                                               calibration_policy=upload.calibration_policy))
    return outcome


@router.post("/import-runs/{run_id}/commit")
def revised_commit(run_id: str, body: RunCommit, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..import_runs import commit_run
    with import_event("import_run_commit") as outcome:
        outcome.update(commit_run(db, actor, run_id, acknowledge_warnings=body.acknowledge_warnings))
    return outcome


class CycleChange(BaseModel):
    previous_cycle_id: str | None = None
    locked: bool | None = None
    target_distribution: list[Annotated[Decimal, Field(ge=0, le=100, decimal_places=2, allow_inf_nan=False)]] | None = Field(default=None, min_length=5, max_length=5)

    @field_validator("target_distribution")
    @classmethod
    def total_is_one_hundred(cls, value):
        if value is not None and sum(value) != Decimal(100):
            raise ValueError("Target percentages must total 100%")
        return value


def read_filters(value):
    try:
        result = json.loads(value)
        if not isinstance(result, dict) or len(result) > 100:
            raise ValueError()
        for key, rule in result.items():
            if not isinstance(key, str):
                raise ValueError()
            if isinstance(rule, list):
                values, op = rule, "any"
            elif isinstance(rule, dict) and set(rule) <= {"op", "values"}:
                op, values = rule.get("op"), rule.get("values", [])
            else:
                raise ValueError()
            if op not in {"any", "not", "contains", "blank", "present", "gte", "lte", "between"} or not isinstance(values, list) or len(values) > 100:
                raise ValueError()
            if any(not isinstance(v, str) or len(v) > 1000 for v in values):
                raise ValueError()
            if op in {"any", "not"} and (not values or any(len(v) != 64 or any(c not in "0123456789abcdef" for c in v) for v in values)):
                raise ValueError()
            if op in {"contains", "gte", "lte"} and (len(values) != 1 or not values[0]):
                raise ValueError()
            if op == "between" and (len(values) != 2 or not all(values)):
                raise ValueError()
        return result
    except (ValueError, TypeError):
        raise HTTPException(422, "Choose valid column filter values")


def require_loaded_cycle(db, cycle_id):
    if not db.get(ReviewCycle, cycle_id):
        raise HTTPException(404, "Review cycle not found")
    if not db.scalar(select(ImportBatch.id).where(ImportBatch.cycle_id == cycle_id, ImportBatch.status == "committed").limit(1)):
        raise HTTPException(404, "No loaded extracts for this review cycle")


@router.post("/imports/preview")
async def preview(request: Request, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > 60_000_000:
            raise HTTPException(413, "Extract pair is too large")
        content.extend(chunk)
    try:
        pair = Pair.model_validate_json(content)
    except ValueError:
        raise HTTPException(422, "Supply two CSV files and a review cycle within the upload limits")
    with import_event("import_preview", upload_bytes=len(content), excluded_pdp_count=len(pair.excluded_pdp_ids)) as outcome:
        outcome.update(stage_import(db, actor, pair.workforce_csv.encode(), pair.pdp_csv.encode(), cycle_name=pair.cycle,
                                    excluded_ids=pair.excluded_pdp_ids, exclusion_reason=pair.exclusion_reason,
                                    filenames={"workforce": pair.workforce_filename, "pdp": pair.pdp_filename}))
    return outcome


@router.get("/imports")
def batches(actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.scalars(select(ImportBatch).join(StagedImport).order_by(ImportBatch.created_at.desc()).limit(50))
    return [payload(batch) for batch in rows]


@router.get("/imports/organisation")
def organisation(actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..access import hierarchy_metrics
    from ..models import Employee, EmployeeAssessment
    state = state_for(db)
    people = list(db.scalars(select(Employee).where(Employee.active.is_(True)).order_by(Employee.employee_name)))
    metrics = hierarchy_metrics(db)
    assessments = list(db.scalars(select(EmployeeAssessment).where(EmployeeAssessment.cycle_id == state.active_cycle_id))) if state.active_cycle_id else []
    active_ids = {person.employee_id for person in people}
    matched = [assessment for assessment in assessments if assessment.employee_id in active_ids and (assessment.source.get("goals") or assessment.source.get("schema_version"))]
    return {"employee_count": len(people), "matched_pdp_count": len(matched),
            "reporting_levels": max((m["reporting_levels"] for m in metrics.values()), default=0),
            "active_cycle_id": state.active_cycle_id,
            "people": [{"employee_id": p.employee_id, "name": p.employee_name, "department": p.department, **metrics[p.employee_id]} for p in people]}


@router.get("/imports/data")
def extract_catalog(actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..extract_view import catalog
    return catalog(db)


@router.get("/imports/data/{cycle_id}/{kind}")
def extract_table(cycle_id: str, kind: Literal["workforce", "pdp"],
                  q: str = Query(default="", max_length=200), offset: int = Query(default=0, ge=0),
                  limit: int = Query(default=25, ge=1, le=100),
                  filters: str = Query(default="{}", max_length=60000),
                  actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..extract_view import table
    require_loaded_cycle(db, cycle_id)
    return table(db, cycle_id, kind, q, offset, limit, read_filters(filters))


@router.get("/imports/data/{cycle_id}/{kind}/values")
def extract_filter_values(cycle_id: str, kind: Literal["workforce", "pdp"],
                          column: str = Query(max_length=100), q: str = Query(default="", max_length=200),
                          search: str = Query(default="", max_length=200),
                          filters: str = Query(default="{}", max_length=60000),
                          actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    from ..extract_view import filter_values
    require_loaded_cycle(db, cycle_id)
    return filter_values(db, cycle_id, kind, column, q, search, read_filters(filters))


@router.post("/imports/{batch_id}/commit")
def commit(batch_id: str, body: Commit, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    with import_event("import_commit") as outcome:
        outcome.update(commit_import(db, actor, batch_id, activate=body.activate))
    return outcome


@router.get("/review-cycles")
def cycles(actor: AppUser = Depends(require_user), db: Session = Depends(get_db)):
    state = state_for(db)
    rows = list(db.scalars(select(ReviewCycle).order_by(ReviewCycle.name.desc())))
    if settings.prototype_mode:
        from ..prototype import CYCLE_ID
        # Retain original demonstration history, but do not offer it as a loaded
        # review once the shared extracts are active. Real imports to it stay visible.
        if state.active_cycle_id != CYCLE_ID and not db.scalar(select(EmployeeAssessment.id).where(EmployeeAssessment.cycle_id == CYCLE_ID).limit(1)):
            rows = [cycle for cycle in rows if cycle.id != CYCLE_ID]
    return {"active_cycle_id": state.active_cycle_id, "revision": state.revision, "cycles": [
        {"id": c.id, "name": c.name, "locked": c.locked, "previous_cycle_id": c.previous_cycle_id,
         "target_distribution": c.target_distribution}
        for c in rows]}


@router.patch("/review-cycles/{cycle_id}")
def change_cycle(cycle_id: str, body: CycleChange, actor: AppUser = Depends(require_admin), db: Session = Depends(get_db)):
    lock_data(db)
    cycle = db.get(ReviewCycle, cycle_id)
    if not cycle:
        raise HTTPException(404, "Review cycle not found")
    if "target_distribution" in body.model_fields_set:
        if cycle.locked:
            raise HTTPException(409, "Unlock the review before changing its target curve")
        cycle.target_distribution = [float(value) for value in body.target_distribution] if body.target_distribution is not None else None
    if "previous_cycle_id" in body.model_fields_set:
        if body.previous_cycle_id == cycle_id or (body.previous_cycle_id and not db.get(ReviewCycle, body.previous_cycle_id)):
            raise HTTPException(422, "Choose a different, existing comparison cycle")
        cycle.previous_cycle_id = body.previous_cycle_id
    if body.locked is not None:
        cycle.locked = body.locked
    bump_revision(db)
    db.add(AccessAudit(actor_id=actor.id, action="review_cycle_changed", target_id=cycle.id,
                       detail=body.model_dump(exclude_unset=True, mode="json")))
    db.commit()
    return {"status": "updated"}
