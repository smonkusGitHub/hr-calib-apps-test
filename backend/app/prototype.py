"""Explicit, isolated, synthetic demonstration. No employer files or identity."""
from datetime import datetime, timedelta, timezone
import csv
import io
import json
import os
from pathlib import Path
import secrets
from uuid import NAMESPACE_URL, uuid5

from fastapi import HTTPException
import jwt
from sqlalchemy import select

from .config import settings
from .imports import DECIMAL_FIELDS, PDP_REQUIRED, WORKFORCE_FIELDS, build_import_plan
from .models import AppUser, CalibrationSession, Employee, Objective, PrototypeAssessment, ReviewCycle, SessionMember, TeamGrant, ImportBatch, WorkforceSnapshot, AppDataState
from .seed import generate_records

AZURE_PROTOTYPE_DB = Path("/home/calibration-synthetic/prototype.sqlite")
PROTOTYPE_DB = (AZURE_PROTOTYPE_DB if settings.prototype_hosting == "azure" else
                Path(__file__).resolve().parent.parent / "data" / "prototype.sqlite")
CYCLE_ID = "prototype-2026"
CYCLE_NAME = "2026 synthetic pilot"
TENANT = str(uuid5(NAMESPACE_URL, "calibration-local-prototype"))
SIGNING_KEY = secrets.token_urlsafe(48)
PEOPLE = [
    ("DEMO-CEO", "Alex Sample", None, "Executive", "Chief executive"),
    ("DEMO-FIN", "Avery Sample", "DEMO-CEO", "Finance", "Finance manager"),
    ("DEMO-MEM", "Blake Example", "DEMO-CEO", "Member Services", "Member services manager"),
    ("DEMO-LEAD", "Casey Fiction", "DEMO-FIN", "Finance", "Finance team leader"),
    ("DEMO-A1", "Drew Example", "DEMO-LEAD", "Finance", "Finance analyst"),
    ("DEMO-A2", "Eden Sample", "DEMO-LEAD", "Finance", "Finance analyst"),
    ("DEMO-A3", "Finley Fiction", "DEMO-FIN", "Finance", "Finance coordinator"),
    ("DEMO-B1", "Gray Example", "DEMO-MEM", "Member Services", "Member adviser"),
    ("DEMO-B2", "Hayden Sample", "DEMO-MEM", "Member Services", "Member adviser"),
    ("DEMO-HR", "Harper Demo", "DEMO-CEO", "People & Culture", "HR partner"),
]
PROFILES = [
    {"id": "demo-finance-manager", "name": "Avery Sample", "role": "manager", "employee_id": "DEMO-FIN",
     "description": "Four Finance descendants; own record excluded."},
    {"id": "demo-member-manager", "name": "Blake Example", "role": "manager", "employee_id": "DEMO-MEM",
     "description": "Two Member Services descendants; own record excluded."},
    {"id": "demo-hr-partner", "name": "Harper Demo", "role": "hr_partner", "employee_id": "DEMO-HR",
     "description": "Finance proxy grant; no automatic access to other teams."},
    {"id": "demo-administrator", "name": "Pilot administrator", "role": "administrator", "employee_id": None,
     "description": "All ten fictional employees; imports, grants and audit."},
]


def validate_mode():
    if not settings.prototype_mode:
        raise HTTPException(404, "Prototype is unavailable")
    if any([settings.entra_tenant_id, settings.entra_audience, settings.entra_spa_client_id, settings.entra_api_scope]):
        raise RuntimeError("Prototype must not use employer identity configuration")
    if settings.prototype_hosting == "azure_postgres":
        from sqlalchemy.engine import make_url
        from sqlalchemy.exc import ArgumentError
        import re
        try:
            url = make_url(settings.sqlalchemy_url)
            valid = (
                settings.deployment_profile == "development"
                and not settings.seed_demo_data
                and re.fullmatch(r"calibration_review_[a-z0-9_]{1,40}", settings.review_database_name)
                and re.fullmatch(r"[a-z0-9-]+\.postgres\.database\.azure\.com", settings.review_database_host)
                and re.fullmatch(r"calibration-review-[a-z0-9-]+", settings.review_site_name)
                and os.environ.get("WEBSITE_SITE_NAME") == settings.review_site_name
                and url.drivername == "postgresql+psycopg2"
                and url.host == settings.review_database_host
                and url.database == settings.review_database_name
                and url.username == settings.review_database_name + "_app"
                and url.password
                and url.port in (None, 5432)
                and url.query.get("sslmode") == "verify-full"
                and set(url.query) <= {"sslmode", "sslrootcert", "connect_timeout"}
            )
        except (ArgumentError, ValueError):
            valid = False
        if not valid:
            raise RuntimeError("Azure PostgreSQL review requires its dedicated site, database, role and verified TLS")
        return
    if settings.sqlalchemy_url != f"sqlite:///{PROTOTYPE_DB}":
        raise RuntimeError("Prototype requires its isolated synthetic database")
    if settings.prototype_hosting == "azure":
        if not os.environ.get("WEBSITE_SITE_NAME") or PROTOTYPE_DB != AZURE_PROTOTYPE_DB:
            raise RuntimeError("Azure prototype requires App Service and its dedicated synthetic database")
    elif os.environ.get("WEBSITE_SITE_NAME"):
        raise RuntimeError("The local prototype must not run on Azure App Service")


def fixture(variant="base"):
    """Generate extracts from invented records; never read the checked-in HR extracts."""
    names = {p[0]: p[1] for p in PEOPLE}
    workforce, pdp = [], []
    for index, (employee_id, name, manager, department, title) in enumerate(PEOPLE):
        row = dict.fromkeys(list(WORKFORCE_FIELDS) + list(DECIMAL_FIELDS) + ["Start Date", "Date of Birth", "Contract End Date"], "")
        first, last = name.split(" ", 1)
        row.update({"User/Employee ID": employee_id, "First Name": first, "Last Name": last, "Title": title,
                    "Position ID": f"DEMO-P{index}", "Manager Employee ID": manager or "", "Manager Name": names.get(manager, ""),
                    "Function": department, "Department": department, "Team": f"{department} pilot team",
                    "Location": "Synthetic Melbourne", "Employment Category": "Full Time", "Employment Status": "Working",
                    "Position Level": "L5" if "manager" in title or employee_id == "DEMO-CEO" else "L3",
                    "Email": f"{employee_id.lower()}@example.invalid", "Login Email": f"{employee_id.lower()}@example.invalid",
                    "FTE": "1", "Reportable FTE": "1", "Start Date": "01/02/2020",
                    # One fictional OLT member, so the OLT filter and reports can be exercised.
                    "OLT": "1" if employee_id == "DEMO-A1" else ""})
        workforce.append(row)
        rating = (index % 3) + 2
        if variant == "refresh" and employee_id == "DEMO-A1":
            rating = 5
        for goal_index in range(4):
            goal = dict.fromkeys(sorted(PDP_REQUIRED) + ["Goal Category", "Employee Department", "Manager Employee ID"], "")
            goal.update({"Employee User ID": employee_id, "Section Name": "My Performance Goals",
                         "Goal Name": f"Synthetic objective {goal_index + 1}", "Goal Metric": "A fictional measurable outcome",
                         "Goal Category": "Role-aligned Performance", "Goal Weight": "12.5", "Goal Self Rating": str(rating),
                         "Goal Official Rating": str(rating), "Overall Goal Rating": str(rating), "Calculated Overall Goal Rating": str(rating),
                         "Manager Comment": "Synthetic manager evidence for this demonstration.",
                         "Employee Comment": "Synthetic self assessment for this demonstration.", "Comment Owner User ID": employee_id,
                         "Employee Department": department, "Manager Employee ID": manager or ""})
            pdp.append(goal)
    if variant == "invalid":
        pdp[0]["Employee User ID"] = "DEMO-UNKNOWN"
    def encode(rows):
        output = io.StringIO(newline="")
        writer = csv.DictWriter(output, fieldnames=list(rows[0]))
        writer.writeheader(); writer.writerows(rows)
        return output.getvalue().encode("utf-8")
    return encode(workforce), encode(pdp)


def recognized_pair(workforce, pdp):
    for variant in ("base", "refresh", "invalid"):
        if (workforce, pdp) == fixture(variant):
            return variant
    raise HTTPException(422, "This prototype accepts only approved test sample files. Real extracts are not permitted.")


def snapshot(record, assessment):
    # No salary / birth date fields are retained, even in the synthetic snapshot.
    return json.loads(json.dumps({"function": record["function"], "team": record["team"],
        "location": record["location"], "employment_category": record["employment_category"],
        "fte": record["fte"], "cycle": CYCLE_NAME, "goals": assessment["goals"]}, default=str))


def seed_prototype(db):
    validate_mode()
    existing = set(db.scalars(select(Employee.employee_id)))
    from .models import AccessAudit
    was_reset = bool(db.scalar(select(AccessAudit.id).where(AccessAudit.action == "application_data_reset").limit(1)))
    # An explicit reset leaves an empty workspace across restarts; do not reseed samples.
    if not existing:
        if was_reset:
            return
    expected = {p[0] for p in PEOPLE}
    if existing:
        # Restart accepts populations loaded through validated, committed imports.
        # Files are validated at intake; their contents are no longer an allowlist.
        from .models import CycleWorkforceSnapshot, EmployeeAssessment
        committed = select(ImportBatch.id).where(ImportBatch.status == "committed")
        imported_ids = set()
        for model in (WorkforceSnapshot, CycleWorkforceSnapshot, EmployeeAssessment):
            imported_ids.update(db.scalars(select(model.employee_id).where(model.batch_id.in_(committed))))
        if not (set() if was_reset else expected) <= existing <= expected | imported_ids or not db.get(ReviewCycle, CYCLE_ID):
            raise RuntimeError("Refusing to use a prototype database with unexpected records")
        return
    plan = build_import_plan(*fixture(), cycle=CYCLE_NAME)
    db.add(ReviewCycle(id=CYCLE_ID, name=CYCLE_NAME, locked=False))
    records = generate_records()
    for index, (employee_id, name, manager, department, title) in enumerate(PEOPLE):
        record = records[index].copy(); record.pop("objectives")
        source, assessment = plan.workforce[employee_id], plan.assessments[employee_id]
        record.update(employee_id=employee_id, employee_name=name, manager_employee_id=manager, department=department,
                      reports_to=source["manager_name"] or "No manager", position_title=title,
                      position_level=source["position_level"], dotted_line_to=None, olt=bool(source.get("olt")),
                      rating_overall_current=assessment["overall"]["value"], rating_overall_calibrated=assessment["overall"]["value"],
                      overall_summary_comments="Fictional performance evidence. No employee information is used.")
        db.add(Employee(**record)); db.flush()
        for order, goal in enumerate(assessment["goals"]):
            db.add(Objective(employee_id=employee_id, sort_order=order, objective_name=goal["name"],
                             rating=goal["official_rating"]["value"], comments=goal["comments"][0]["manager_comment"]))
        db.add(PrototypeAssessment(employee_id=employee_id, data=snapshot(source, assessment)))
    for profile in PROFILES:
        db.add(AppUser(id=profile["id"], tenant_id=TENANT, object_id=str(uuid5(NAMESPACE_URL, profile["id"])),
                       employee_id=profile["employee_id"], role=profile["role"], active=True))
    db.flush()
    db.add(TeamGrant(user_id="demo-hr-partner", manager_employee_id="DEMO-FIN", can_calibrate=True))
    db.add(CalibrationSession(id="demo-finance-session", name="Finance — synthetic calibration",
                             manager_employee_id="DEMO-FIN", owner_id="demo-finance-manager", active=True, revision=1))
    db.flush()
    db.add(SessionMember(session_id="demo-finance-session", user_id="demo-hr-partner", can_manage=True))
    db.commit()


def issue_token(profile_id):
    if profile_id not in {p["id"] for p in PROFILES}:
        raise HTTPException(404, "Demo persona not found")
    now = datetime.now(timezone.utc)
    token = jwt.encode({"sub": profile_id, "aud": "local-calibration-prototype", "iss": "synthetic-prototype",
                        "iat": now, "exp": now + timedelta(hours=2)}, SIGNING_KEY, algorithm="HS256")
    return "prototype." + token


def resolve_token(token, db):
    validate_mode()
    if not token.startswith("prototype."):
        raise HTTPException(401, "Choose a synthetic persona")
    try:
        claims = jwt.decode(token.removeprefix("prototype."), SIGNING_KEY, algorithms=["HS256"],
                            audience="local-calibration-prototype", issuer="synthetic-prototype",
                            options={"require": ["sub", "iat", "exp"]})
    except jwt.PyJWTError:
        raise HTTPException(401, "Prototype session expired; choose your persona again")
    user = db.get(AppUser, claims["sub"])
    if not user or not user.active or user.tenant_id != TENANT:
        raise HTTPException(403, "Demo access is unavailable")
    return user
