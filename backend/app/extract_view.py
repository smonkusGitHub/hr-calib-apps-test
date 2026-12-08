"""Administrator-only tabular views of retained, validated import fields."""
from datetime import timezone
from collections import Counter
from hashlib import sha256
from fastapi import HTTPException
from sqlalchemy import select
from .imports import WORKFORCE_FIELDS, DECIMAL_FIELDS, RESTRICTED_WORKFORCE_KEYS
from .models import CycleWorkforceSnapshot, EmployeeAssessment, ImportBatch, ReviewCycle
from .import_service import state_for

WORKFORCE_COLUMNS = {**WORKFORCE_FIELDS, **DECIMAL_FIELDS,
    "Start Date": "start_date", "Date of Birth": "birth_date", "Contract End Date": "contract_end_date", "OLT": "olt"}
PDP_COLUMNS = ["Employee User ID", "Employee name", "Section Name", "Goal Name", "Goal Metric", "Goal Category",
    "Goal Weight", "Goal Self Rating", "Goal Official Rating", "Overall Goal Rating", "Calculated Overall Goal Rating",
    "Manager Comment", "Employee Comment", "Comment Owner User ID"]


def committed_batches(db):
    batches = list(db.scalars(select(ImportBatch).where(ImportBatch.status == "committed")))
    return sorted(batches, key=lambda batch: batch.summary.get("committed_at") or
                  batch.created_at.replace(tzinfo=timezone.utc).isoformat(), reverse=True)


def catalog(db):
    state = state_for(db)
    current = db.get(ReviewCycle, state.active_cycle_id) if state.active_cycle_id else None
    batches = committed_batches(db)
    latest = {}
    filenames = {}
    for batch in batches:
        latest.setdefault(batch.cycle_id, batch)
        retained = filenames.setdefault(batch.cycle_id, {})
        for kind in ("workforce", "pdp"):
            name = batch.summary.get("filenames", {}).get(kind)
            if name and batch.summary.get(kind + "_uploaded", True):
                retained.setdefault(kind, name)
    cycles = []
    for cycle in db.scalars(select(ReviewCycle).order_by(ReviewCycle.name.desc())):
        if cycle.id not in latest:
            continue
        batch = latest[cycle.id]
        cycles.append({"id": cycle.id, "name": cycle.name,
            "role": "current" if current and cycle.id == current.id else
                    "comparison" if current and cycle.id == current.previous_cycle_id else "historical",
            "batch_id": batch.id, "loaded_at": batch.summary.get("committed_at") or batch.created_at.replace(tzinfo=timezone.utc).isoformat(),
            "filenames": filenames.get(cycle.id, {}),
            "source": batch.source, "excluded_pdp_count": len(batch.summary.get("excluded_pdp_ids", []))})
    return {"active_cycle_id": state.active_cycle_id,
            "comparison_cycle_id": current.previous_cycle_id if current else None, "cycles": cycles}


def rating(value):
    return value.get("value") if value.get("value") is not None else {
        "unrated": "Unrated", "too_new_to_rate": "Too New To Rate"}.get(value.get("status"), "")


def loaded_rows(db, cycle_id, kind):
    snapshots = list(db.scalars(select(CycleWorkforceSnapshot).where(CycleWorkforceSnapshot.cycle_id == cycle_id)
        .order_by(CycleWorkforceSnapshot.employee_id)))
    people = {row.employee_id: row.data for row in snapshots}
    rows = []
    if kind == "workforce":
        # Restricted columns are omitted for every cycle, including legacy ones without an age key.
        # Columns drive the filter-values endpoint too, so they cannot be requested either.
        mapping = {k: v for k, v in WORKFORCE_COLUMNS.items() if v not in RESTRICTED_WORKFORCE_KEYS}
        if any("age" in snapshot.data for snapshot in snapshots):
            mapping["Age"] = "age"
        columns = list(mapping)
        for snapshot in snapshots:
            if snapshot.data.get("_pending_workforce"):
                continue
            values = []
            for key in mapping.values():
                value = snapshot.data.get(key)
                values.append(value.get("value") if isinstance(value, dict) else value)
            rows.append(values)
        employee_count = len(rows)
    else:
        employee_count = 0
        assessments = list(db.scalars(select(EmployeeAssessment).where(EmployeeAssessment.cycle_id == cycle_id).order_by(EmployeeAssessment.employee_id)))
        if assessments and all("rows" in a.source for a in assessments if a.source.get("schema_version")) and any("rows" in a.source for a in assessments):
            from .revised_imports import PDP_COLUMNS as SOURCE_COLUMNS
            columns = next((list(a.source["columns"]) for a in assessments if a.source.get("columns")), list(SOURCE_COLUMNS))
            if not any(a.source.get("columns") for a in assessments) and any("Review Checks" in row for a in assessments for row in a.source.get("rows", [])):
                columns.append("Review Checks")
            for assessment in assessments:
                retained = assessment.source.get("rows", [])
                if retained:
                    employee_count += 1
                    rows.extend([[row.get(column, "") for column in columns] for row in retained])
            return columns, rows, employee_count, bool(snapshots)
        if any(a.source.get("schema_version") for a in assessments):
            columns = ["Employee User ID", "Employee name", "Section", "Goal Key", "Goal Name", "Metric / Description", "Category",
                "Weight (%)", "Source Weight", "Weight Unit", "Self Rating — year-end", "Official Rating — year-end",
                "Overall Rating", "Calculated Overall Rating", "Unadjusted Overall Rating", "Original Overall Rating",
                "Employee comment", "Reviewer comments", "Reviewer IDs"]
            for assessment in assessments:
                source = assessment.source
                if not source.get("schema_version") or assessment.employee_id not in people:
                    continue
                employee_count += 1 if source.get("overall_review") else 0
                person = people[assessment.employee_id]
                name = " ".join(filter(None, [person.get("first_name"), person.get("last_name")]))
                review = source.get("overall_review", {})
                common = [rating(source.get("overall", {})), source.get("calculated"), source.get("unadjusted") if source.get("unadjusted") is not None else source.get("unadjusted_status"), source.get("original_overall")]
                rows.append([assessment.employee_id, name, "Overall Rating", None, "Overall Rating", None, None, None, None, None,
                    review.get("self_rating"), review.get("official_rating"), *common, review.get("employee_comment"), review.get("reviewer_comment"), review.get("reviewer_ids")])
                for goal in source.get("goals", []):
                    for comment in goal.get("comments") or [{}]:
                        rows.append([assessment.employee_id, name, goal.get("section"), goal.get("source_key"), goal.get("name"), goal.get("metric"), goal.get("category"),
                            goal.get("weight"), goal.get("source_weight"), goal.get("weight_unit"), rating(goal.get("self_rating", {})), rating(goal.get("official_rating", {})),
                            *common, comment.get("employee_comment"), comment.get("manager_comment"), comment.get("reviewer_ids", goal.get("reviewer_ids"))])
            return columns, rows, employee_count, bool(snapshots)
        columns = PDP_COLUMNS
        employee_count = 0
        latest = next(batch for batch in committed_batches(db) if batch.cycle_id == cycle_id)
        for assessment in db.scalars(select(EmployeeAssessment).where(EmployeeAssessment.cycle_id == cycle_id)
            .where(EmployeeAssessment.batch_id == latest.id)
            .order_by(EmployeeAssessment.employee_id)):
            source = assessment.source
            if source.get("goals"):
                employee_count += 1
            person = people.get(assessment.employee_id, {})
            name = " ".join(filter(None, [person.get("first_name"), person.get("last_name")])) or None
            for goal in source.get("goals", []):
                for comment in goal.get("comments") or [{}]:
                    rows.append([assessment.employee_id, name, goal.get("section"), goal.get("name"), goal.get("metric"),
                        goal.get("category"), goal.get("weight"), rating(goal.get("self_rating", {})),
                        rating(goal.get("official_rating", {})), rating(source.get("overall", {})), source.get("calculated"),
                        comment.get("manager_comment"), comment.get("employee_comment"), comment.get("comment_owner_id")])
    return columns, rows, employee_count, bool(snapshots)


def searchable_rows(db, cycle_id, kind):
    # Audit views expose retained extract columns only, without Workforce enrichment.
    return loaded_rows(db, cycle_id, kind)


def filtered_rows(columns, rows, query, filters):
    if any(column not in columns for column in filters):
        raise HTTPException(422, "Unknown extract filter column")
    for column, rule in filters.items():
        index = columns.index(column)
        op, values = ("any", rule) if isinstance(rule, list) else (rule["op"], rule.get("values", []))
        def matches(row):
            text = cell_value(row[index])
            if op == "blank": return not text
            if op == "present": return bool(text)
            if op == "contains": return values[0].casefold() in text.casefold()
            if op in {"any", "not"}:
                hit = value_token(text) in set(values)
                return not hit if op == "not" else hit
            if not text: return False
            try:
                if "date" in column.casefold():
                    from datetime import date
                    value, low = date.fromisoformat(text), date.fromisoformat(values[0])
                    high = date.fromisoformat(values[1]) if op == "between" else low
                else:
                    from decimal import Decimal
                    value, low = Decimal(text), Decimal(values[0])
                    high = Decimal(values[1]) if op == "between" else low
                    if not all(v.is_finite() for v in (value, low, high)): return False
                return value >= low if op == "gte" else value <= low if op == "lte" else low <= value <= high
            except (ValueError, ArithmeticError):
                return False
        rows = [row for row in rows if matches(row)]
    words = query.strip().casefold().split()
    if words:
        rows = [row for row in rows if all(word in " ".join(str(value) for value in row if value is not None).casefold() for word in words)]
    return rows


def cell_value(value):
    return "" if value is None else str(value)


def value_token(value):
    # URLs/logs carry opaque choices rather than whole comments, pay or names.
    return sha256(value.encode()).hexdigest()


def table(db, cycle_id, kind, query, offset, limit, filters=None):
    columns, rows, employee_count, workforce_available = searchable_rows(db, cycle_id, kind)
    total = len(rows)
    rows = filtered_rows(columns, rows, query, filters or {})
    return {"cycle_id": cycle_id, "extract": kind, "columns": columns, "rows": rows[offset:offset + limit],
            "total": total, "matched": len(rows), "employee_count": employee_count, "offset": offset, "limit": limit,
            "workforce_available": workforce_available}


def filter_values(db, cycle_id, kind, column, query, search, filters):
    columns, rows, _, _ = searchable_rows(db, cycle_id, kind)
    if column not in columns:
        raise HTTPException(422, "Unknown extract filter column")
    rows = filtered_rows(columns, rows, query, {key: values for key, values in filters.items() if key != column})
    index = columns.index(column)
    counts = Counter(cell_value(row[index]) for row in rows)
    values = sorted((value for value in counts if search.casefold() in value.casefold()), key=str.casefold)
    return {"column": column, "total": len(values),
            "values": [{"value": value, "token": value_token(value), "count": counts[value]} for value in values[:100]]}
