"""Shared, read-only Workforce/PDP validation for upload and Blob ingestion."""
from __future__ import annotations

import argparse
import csv
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import io
import json
import math
from pathlib import Path
import re

WORKFORCE_FIELDS = {
    "User/Employee ID": "employee_id", "First Name": "first_name", "Last Name": "last_name",
    "Title": "position_title", "Position ID": "position_id", "Manager Position ID": "manager_position_id",
    "Manager Employee ID": "manager_employee_id", "Manager Name": "manager_name", "Function": "function",
    "Department": "department", "Team": "team", "Location": "location", "Employment Category": "employment_category",
    "Employment Status": "employment_status", "Position Level": "position_level", "Pay Grade": "pay_grade",
    "Cost Centre": "cost_centre", "Cost Centre Code": "cost_centre_code", "Email": "email",
    "Login Email": "login_email", "Gender": "gender", "Currency": "currency",
}
DECIMAL_FIELDS = {"Gross Amount": "gross_amount", "Full Time Gross Amount": "full_time_gross_amount",
                  "Full Time Fixed Salary": "full_time_fixed_salary", "Hourly Pay": "hourly_pay",
                  "FTE": "fte", "Reportable FTE": "reportable_fte"}
# Restricted fields: stored at import but never returned to the browser (privacy; SSO guide).
# Single source of truth for employee responses and the administrator extract viewer.
RESTRICTED_WORKFORCE_KEYS = frozenset({"birth_date", "gross_amount", "full_time_gross_amount",
    "full_time_fixed_salary", "hourly_pay", "currency", "login_email", "pay_grade"})
PDP_REQUIRED = {"Employee User ID", "Section Name", "Goal Name", "Goal Metric", "Goal Weight",
                "Goal Self Rating", "Goal Official Rating", "Overall Goal Rating", "Calculated Overall Goal Rating",
                "Manager Comment", "Employee Comment", "Comment Owner User ID"}
SECTIONS = {"Mid-Year Assessment", "My Development Goals", "My Performance Goals", "My Team Goal",
            "My Values Goal", "My Leadership Goal"}
WORKFORCE_REQUIRED = {"User/Employee ID", "First Name", "Last Name", "Title", "Manager Employee ID",
                      "Manager Name", "Department", "Employment Status", "Position Level"}
MISSING_RATINGS = {"": "missing", "Unrated": "unrated", "Too New To Rate": "too_new_to_rate"}


def numeric_rating(value):
    """Coerce a stored rating to a finite float; status text, blanks and garbage become None."""
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value.strip() if isinstance(value, str) else value)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if math.isfinite(number) else None


@dataclass
class ImportPlan:
    cycle: str
    workforce_sha256: str
    pdp_sha256: str
    workforce: dict[str, dict] = field(default_factory=dict)
    assessments: dict[str, dict] = field(default_factory=dict)
    issues: list[dict] = field(default_factory=list)
    counts: dict[str, int] = field(default_factory=dict)

    def issue(self, severity, code, count=1):
        for issue in self.issues:
            if issue["severity"] == severity and issue["code"] == code:
                issue["count"] += count
                return
        self.issues.append({"severity": severity, "code": code, "count": count})

    def summary(self):
        # Never include employee records, comments, pay or identities in dry-run logs.
        return {"cycle": self.cycle, "workforce_sha256": self.workforce_sha256, "pdp_sha256": self.pdp_sha256,
                "valid": not any(i["severity"] == "error" for i in self.issues),
                "counts": self.counts, "issues": self.issues}


def _rows(data: bytes, required: set[str], *, allow_empty=False) -> list[dict[str, str]]:
    if len(data) > 25 * 1024 * 1024:
        raise ValueError("CSV exceeds the 25 MB limit")
    try:
        reader = csv.DictReader(io.StringIO(data.decode("utf-8-sig"), newline=""))
        headers = [(h.strip() if h != "First Na,e" else "First Name") for h in (reader.fieldnames or [])]
        if len(set(headers)) != len(headers):
            raise ValueError("Duplicate CSV headers")
        if not required.issubset(headers):
            raise ValueError("Missing columns: " + ", ".join(sorted(required - set(headers))))
        reader.fieldnames = headers
        rows = []
        for row in reader:
            if None in row or any(v is None for v in row.values()):
                raise ValueError("CSV row has the wrong number of columns")
            rows.append({k: v.strip() for k, v in row.items()})
        if not rows and not allow_empty:
            raise ValueError("CSV has no data rows")
        return rows
    except (UnicodeDecodeError, csv.Error) as error:
        raise ValueError("CSV must be well-formed UTF-8") from error


def _number(value: str, plan: ImportPlan, code: str, *, currency=False):
    if not value:
        return None
    if currency:
        value = value.removeprefix("$").strip()
        if value == "-":
            plan.issue("warning", "pay_amount_not_supplied")
            return None
    try:
        if not re.fullmatch(r"-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?", value):
            raise InvalidOperation
        number = Decimal(value.replace(",", ""))
        if not number.is_finite():
            raise InvalidOperation
        return number
    except InvalidOperation:
        plan.issue("error", code)
        return None


def _olt(value: str, plan: ImportPlan) -> bool:
    """Optional Workforce OLT flag for the individual only: "1" is OLT, blank (or no column) is not.
    Any other value, including "0", is rejected rather than guessed. Never grants permissions."""
    if value == "":
        return False
    if value == "1":
        return True
    plan.issue("error", "invalid_olt")
    return False


def _rating(value: str, plan: ImportPlan):
    if value in MISSING_RATINGS:
        return {"value": None, "status": MISSING_RATINGS[value]}
    try:
        number = Decimal(value)
        if not number.is_finite() or not 1 <= number <= 5:
            raise InvalidOperation
        return {"value": int(number) if number == number.to_integral() else float(number), "status": "rated"}
    except InvalidOperation:
        plan.issue("error", "invalid_rating")
        return {"value": None, "status": "invalid"}


def _date(value: str, plan: ImportPlan, *, birth=False):
    if not value:
        return None
    for fmt in ("%d/%m/%Y", "%Y-%m-%d"):
        try:
            return {"value": datetime.strptime(value, fmt).date().isoformat(), "precision": "day"}
        except ValueError:
            pass
    if birth:
        try:
            date = datetime.strptime(value, "%b %Y")
            plan.issue("warning", "birth_month_only")
            return {"value": date.strftime("%Y-%m"), "precision": "month"}
        except ValueError:
            pass
    plan.issue("error", "invalid_date")
    return None


def build_import_plan(workforce: bytes, pdp: bytes, *, cycle: str,
                      goal_key_column: str | None = None, comment_context_column: str | None = None, allow_empty_pdp=False) -> ImportPlan:
    if not cycle.strip() or len(cycle.strip()) > 100:
        raise ValueError("An explicit review cycle (1–100 characters) is required")
    plan = ImportPlan(cycle.strip(), sha256(workforce).hexdigest(), sha256(pdp).hexdigest())
    workforce_rows = _rows(workforce, WORKFORCE_REQUIRED)
    pdp_rows = _rows(pdp, PDP_REQUIRED, allow_empty=allow_empty_pdp)
    login_emails = set()
    for row in workforce_rows:
        employee_id = row["User/Employee ID"]
        if not employee_id or len(employee_id) > 32 or employee_id in plan.workforce:
            plan.issue("error", "missing_or_duplicate_employee_id")
            continue
        record = {target: row.get(source) or None for source, target in WORKFORCE_FIELDS.items()}
        for name_key in ("first_name", "last_name"):
            record[name_key] = clean_name(record[name_key]) or None
        for source, target in DECIMAL_FIELDS.items():
            record[target] = _number(row.get(source, ""), plan, "invalid_workforce_number", currency=source not in {"FTE", "Reportable FTE"})
        record["start_date"] = _date(row.get("Start Date", ""), plan)
        record["birth_date"] = _date(row.get("Date of Birth", ""), plan, birth=True)
        record["contract_end_date"] = _date(row.get("Contract End Date", ""), plan)
        record["olt"] = _olt(row.get("OLT", ""), plan)
        email = (record["login_email"] or "").casefold()
        if email and ("@" not in email or email in login_emails):
            plan.issue("error", "missing_or_duplicate_login_email")
        login_emails.add(email)
        limits = {"position_title": 160, "position_level": 32, "department": 80,
                  "manager_name": 120, "manager_employee_id": 32, "employment_status": 32}
        if any(len(record.get(key) or "") > limit for key, limit in limits.items()) or len(
                " ".join(filter(None, [record["first_name"], record["last_name"]]))) > 120:
            plan.issue("error", "workforce_field_too_long")
        plan.workforce[employee_id] = record
        # App Role and identity columns in an extract never grant application access.
    for employee_id, record in plan.workforce.items():
        parent = record["manager_employee_id"]
        if parent and parent not in plan.workforce:
            plan.issue("error", "manager_not_in_workforce")
        seen = {employee_id}
        while parent and parent in plan.workforce:
            if parent in seen:
                plan.issue("error", "hierarchy_cycle")
                break
            seen.add(parent)
            parent = plan.workforce[parent]["manager_employee_id"]
    fingerprints = set()
    goal_keys: dict[tuple, dict] = {}
    department_mismatches = set()
    for row in pdp_rows:
        fingerprint = tuple(row.items())
        if fingerprint in fingerprints:
            plan.issue("warning", "exact_duplicate_pdp_row")
            continue
        fingerprints.add(fingerprint)
        employee_id = row["Employee User ID"]
        if not employee_id or len(employee_id) > 32:
            plan.issue("error", "invalid_pdp_employee_id")
            continue
        if row["Section Name"] not in SECTIONS:
            plan.issue("error", "unknown_pdp_section")
        overall = _rating(row["Overall Goal Rating"], plan)
        calculated = None if row["Calculated Overall Goal Rating"] in MISSING_RATINGS else _number(
            row["Calculated Overall Goal Rating"], plan, "invalid_calculated_rating")
        if calculated is not None and not 0 <= calculated <= 5:
            plan.issue("error", "calculated_rating_out_of_range")
        assessment = plan.assessments.setdefault(employee_id, {"overall": overall, "calculated": calculated, "goals": []})
        if assessment["overall"] != overall or assessment["calculated"] != calculated:
            plan.issue("error", "conflicting_overall_rating")
        goal = {"section": row["Section Name"], "name": row["Goal Name"], "metric": row["Goal Metric"],
                "category": row.get("Goal Category", ""), "weight": _number(row["Goal Weight"], plan, "invalid_goal_weight"),
                "self_rating": _rating(row["Goal Self Rating"], plan),
                "official_rating": _rating(row["Goal Official Rating"], plan)}
        if goal_key_column:
            goal["source_key"] = row.get(goal_key_column, "")
        comment = {"manager_comment": row["Manager Comment"] or None, "employee_comment": row["Employee Comment"] or None,
                   "comment_owner_id": row["Comment Owner User ID"] or None}
        if comment_context_column:
            comment["reviewer_ids"] = row.get(comment_context_column) or None
        if goal["weight"] is not None and not 0 <= goal["weight"] <= 100:
            plan.issue("error", "goal_weight_out_of_range")
        key = (employee_id, goal["section"], goal.get("source_key", goal["name"]), goal["metric"])
        if key in goal_keys:
            # No immutable goal IDs exist: do not choose a conflicting row silently.
            existing = goal_keys[key]
            if {k: v for k, v in existing.items() if k != "comments"} != goal:
                plan.issue("error", "conflicting_goal_rows")
            elif comment not in existing["comments"]:
                existing["comments"].append(comment)
                plan.issue("warning", "additional_goal_comment")
            else:
                plan.issue("warning", "repeated_goal_row")
        else:
            goal["comments"] = [comment]
            goal_keys[key] = goal
            assessment["goals"].append(goal)
        source = plan.workforce.get(employee_id)
        if source:
            if row.get("Employee Department") and row["Employee Department"] != source["department"]:
                department_mismatches.add(employee_id)
            if row.get("Manager Employee ID", source["manager_employee_id"] or "") != (source["manager_employee_id"] or ""):
                plan.issue("error", "manager_conflicts_with_workforce")
    workforce_ids, pdp_ids = set(plan.workforce), set(plan.assessments)
    unmatched = pdp_ids - workforce_ids
    if unmatched:
        plan.issue("error", "pdp_employee_not_in_workforce", len(unmatched))
    if workforce_ids - pdp_ids:
        plan.issue("warning", "workforce_employee_without_pdp", len(workforce_ids - pdp_ids))
    if department_mismatches:
        plan.issue("warning", "department_uses_workforce", len(department_mismatches))
    plan.counts = {"workforce_rows": len(workforce_rows), "workforce_employees": len(workforce_ids),
                   "pdp_rows": len(pdp_rows), "pdp_employees": len(pdp_ids),
                   "matched_employees": len(workforce_ids & pdp_ids), "pdp_only_employees": len(unmatched),
                   "workforce_only_employees": len(workforce_ids - pdp_ids)}
    return plan


def clean_name(value) -> str:
    """Trim a name part and collapse any internal whitespace run (including NBSP) to one space."""
    return " ".join(str(value or "").split())


def display_name(*parts) -> str:
    """Join name parts with single spaces; blank parts leave no stray space."""
    return " ".join(filter(None, (clean_name(part) for part in parts)))


def workforce_email(record: dict) -> str | None:
    """Workforce "Email" for employees.email: trimmed; blank or over 254 characters becomes None (never invented).
    Contact data only: it never grants application access."""
    value = (record.get("email") or "").strip()
    return value if 0 < len(value) <= 254 else None


def main():
    parser = argparse.ArgumentParser(description="Read-only import dry run; prints counts and validation issues only")
    parser.add_argument("--workforce", required=True, type=Path)
    parser.add_argument("--pdp", required=True, type=Path)
    parser.add_argument("--cycle", required=True)
    args = parser.parse_args()
    try:
        plan = build_import_plan(args.workforce.read_bytes(), args.pdp.read_bytes(), cycle=args.cycle)
    except (ValueError, OSError) as error:
        parser.exit(2, f"Import validation failed: {error}\n")
    print(json.dumps(plan.summary(), indent=2))
    raise SystemExit(0 if plan.summary()["valid"] else 1)


if __name__ == "__main__":
    main()
