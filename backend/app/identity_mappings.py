"""Administrator import of employee -> Microsoft Entra user object ID mappings.

A mapping only records who an employee is in Entra so administrators don't have to look up
object IDs when adding accounts. It never grants access, assigns a role or creates HR team
permissions: app_users remains the only source of access. Workforce uploads never touch it, and
rows omitted from a later mapping file are left as they are (never removed automatically).
"""
import csv
import io
from hashlib import sha256
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .config import settings
from .models import AccessAudit, AppUser, Employee, EmployeeIdentity

HEADERS = ("Employee ID", "Entra Object ID")
MAX_BYTES = 2_000_000
MAX_ROWS = 50_000
ERROR_TEXT = {
    "missing_employee_id": "Employee ID is blank",
    "invalid_object_id": "Entra Object ID is not a valid ID (expected 36 characters such as 35173b79-4a91-…)",
    "application_id_not_user": "This is the calibration app's own application/client ID, not a person's user Object ID",
    "employee_not_found": "No employee with this ID in the loaded Workforce data (check leading zeros)",
    "employee_not_current": "This employee is not in the current Workforce extract",
    "duplicate_employee_in_file": "This Employee ID appears more than once in the file",
    "duplicate_object_in_file": "This Entra Object ID is given to more than one employee in the file",
    "object_mapped_to_other_employee": "This Entra Object ID is already mapped to a different employee",
    "account_identity_conflict": "An existing app account would end up with a different Entra identity; change the account first",
}


def _canonical_uuid(value: str) -> str | None:
    try:
        return str(UUID(value.strip()))
    except (ValueError, AttributeError):
        return None


def parse(text: str) -> list[tuple[int, str, str]]:
    """Read the CSV strictly: exactly the two expected columns; values kept as text (leading zeros intact)."""
    if len(text.encode("utf-8")) > MAX_BYTES:
        raise HTTPException(413, "The mapping file is larger than 2 MB")
    reader = csv.reader(io.StringIO(text.lstrip("﻿")))
    try:
        header = [cell.strip() for cell in next(reader)]
    except StopIteration:
        raise HTTPException(422, "The mapping file is empty") from None
    if [h.casefold() for h in header] != [h.casefold() for h in HEADERS]:
        raise HTTPException(422, f"The file must have exactly two columns: {HEADERS[0]},{HEADERS[1]}")
    rows = []
    for number, cells in enumerate(reader, start=2):
        if not any(cell.strip() for cell in cells):
            continue
        if len(cells) != 2 or any(len(cell) > 100 for cell in cells):
            raise HTTPException(422, f"Row {number} must have exactly two short values: {HEADERS[0]},{HEADERS[1]}")
        rows.append((number, cells[0].strip(), cells[1].strip()))
        if len(rows) > MAX_ROWS:
            raise HTTPException(413, f"The mapping file has more than {MAX_ROWS} rows")
    if not rows:
        raise HTTPException(422, "The mapping file has no data rows")
    return rows


def plan(db: Session, text: str) -> dict:
    """Classify every row as add, change, unchanged or error. Reads only; nothing is saved."""
    rows = parse(text)
    tenant = settings.entra_tenant_id
    app_ids = {_canonical_uuid(v) for v in (settings.entra_spa_client_id, settings.entra_audience) if v} - {None}
    employee_ids = {r[1] for r in rows}
    employees = {e.employee_id: e for e in db.scalars(select(Employee).where(Employee.employee_id.in_(employee_ids)))}
    existing = {m.employee_id: m.object_id for m in db.scalars(select(EmployeeIdentity).where(EmployeeIdentity.tenant_id == tenant))}
    owner_of = {object_id: employee_id for employee_id, object_id in existing.items()}
    accounts = list(db.scalars(select(AppUser).where(AppUser.tenant_id == tenant)))
    account_by_object = {a.object_id: a for a in accounts}
    account_by_employee = {a.employee_id: a for a in accounts if a.employee_id and a.active}
    employee_count, object_count = {}, {}
    for _, employee_id, object_text in rows:
        employee_count[employee_id] = employee_count.get(employee_id, 0) + 1
        object_id = _canonical_uuid(object_text)
        if object_id:
            object_count[object_id] = object_count.get(object_id, 0) + 1
    results = []
    for number, employee_id, object_text in rows:
        object_id = _canonical_uuid(object_text)
        employee = employees.get(employee_id)
        if not employee_id:
            code = "missing_employee_id"
        elif not object_id:
            code = "invalid_object_id"
        elif object_id in app_ids:
            code = "application_id_not_user"
        elif employee is None:
            code = "employee_not_found"
        elif not employee.active:
            code = "employee_not_current"
        elif employee_count[employee_id] > 1:
            code = "duplicate_employee_in_file"
        elif object_count[object_id] > 1:
            code = "duplicate_object_in_file"
        elif owner_of.get(object_id) not in (None, employee_id):
            code = "object_mapped_to_other_employee"
        elif ((account := account_by_object.get(object_id)) and account.employee_id not in (None, employee_id)) or (
                (linked := account_by_employee.get(employee_id)) and linked.object_id != object_id):
            code = "account_identity_conflict"
        else:
            code = None
        if code:
            status = "error"
        elif existing.get(employee_id) == object_id:
            status = "unchanged"
        elif employee_id in existing:
            status = "change"
        else:
            status = "add"
        results.append({"row": number, "employee_id": employee_id, "object_id": object_id or object_text,
                        "employee_name": employee.employee_name if employee else None, "status": status,
                        "previous_object_id": existing.get(employee_id) if status == "change" else None,
                        "error": ERROR_TEXT[code] if code else None, "error_code": code})
    counts = {key: sum(r["status"] == key for r in results) for key in ("add", "change", "unchanged", "error")}
    return {"sha256": sha256(text.encode("utf-8")).hexdigest(), "rows": len(results), "counts": counts,
            "can_confirm": counts["error"] == 0 and (counts["add"] + counts["change"]) > 0,
            "results": results}


def commit(db: Session, actor: AppUser, text: str, expected_sha256: str) -> dict:
    """Apply a previewed file. All-or-nothing: refused if the file changed or any row has an error."""
    preview = plan(db, text)
    if preview["sha256"] != expected_sha256:
        raise HTTPException(409, "The file is different from the one you previewed; preview it again")
    if preview["counts"]["error"]:
        raise HTTPException(422, "Fix the rows with errors and preview again; nothing was saved")
    tenant = settings.entra_tenant_id
    for row in preview["results"]:
        if row["status"] == "add":
            db.add(EmployeeIdentity(employee_id=row["employee_id"], tenant_id=tenant, object_id=row["object_id"], updated_by=actor.id))
        elif row["status"] == "change":
            mapping = db.get(EmployeeIdentity, row["employee_id"])
            mapping.object_id, mapping.updated_by, mapping.updated_at = row["object_id"], actor.id, func.now()
    db.add(AccessAudit(actor_id=actor.id, action="identity_mappings_imported", target_id="identity_mappings",
                       detail={"sha256": preview["sha256"], **{k: preview["counts"][k] for k in ("add", "change", "unchanged")}}))
    db.commit()
    return {"counts": preview["counts"]}


def mapped_object_ids(db: Session, employee_ids: list[str]) -> dict[str, str]:
    if not employee_ids:
        return {}
    return dict(db.execute(select(EmployeeIdentity.employee_id, EmployeeIdentity.object_id).where(
        EmployeeIdentity.employee_id.in_(employee_ids), EmployeeIdentity.tenant_id == settings.entra_tenant_id)).all())


def require_matching_identity(db: Session, employee_id: str | None, object_id: str) -> None:
    """An account linked to an employee must use that employee's imported identity, when one exists."""
    if not employee_id:
        return
    mapped = mapped_object_ids(db, [employee_id]).get(employee_id)
    if mapped and mapped != object_id:
        raise HTTPException(409, f"This employee's imported Entra identity is {mapped}, which doesn't match this account's Object ID. "
                                 "Check the person, or correct the mapping first.")


def coverage(db: Session) -> dict:
    active = select(Employee.employee_id).where(Employee.active.is_(True))
    total = db.scalar(select(func.count()).select_from(active.subquery())) or 0
    mapped = db.scalar(select(func.count()).select_from(EmployeeIdentity).where(
        EmployeeIdentity.employee_id.in_(active), EmployeeIdentity.tenant_id == settings.entra_tenant_id)) or 0
    return {"current_employees": total, "mapped": mapped}
