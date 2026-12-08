"""Organisation curve benchmarks. Only predefined whole-group aggregates leave this module."""
from math import floor
from datetime import date
from sqlalchemy import select
from .models import Employee, EmployeeAssessment, WorkforceSnapshot, ReviewDecision, ImportBatch
from .review_rules import automatic_exclusion, tenure
from .category_bands import read_bands, band_label

MINIMUM_RATED = 5


def benchmark_groups(db, cycle, dimension):
    if not cycle:
        return []
    employees = db.execute(select(Employee.employee_id, Employee.manager_employee_id, Employee.department, Employee.position_level, Employee.employment_status).where(Employee.active.is_(True))).all()
    parents = {row.employee_id: row.manager_employee_id for row in employees}
    snapshots = {row.employee_id: row for row in db.scalars(select(WorkforceSnapshot))}
    workforce = {key: row.data for key,row in snapshots.items()}
    batches = {row.id: row for row in db.scalars(select(ImportBatch))}
    bands = read_bands(db)
    assessments = {row.employee_id: row for row in db.scalars(select(EmployeeAssessment).where(EmployeeAssessment.cycle_id == cycle.id))}
    decisions = {row.employee_id: row.excluded for row in db.scalars(select(ReviewDecision).where(ReviewDecision.cycle_id == cycle.id)) if row.excluded is not None}
    groups = {}
    for person in employees:
        assessment = assessments.get(person.employee_id)
        if assessment is None or assessment.calibrated_rating is None:
            continue
        data = workforce.get(person.employee_id, {})
        start = (data.get('start_date') or {}).get('value')
        excluded = decisions.get(person.employee_id)
        is_excluded = excluded if excluded is not None else automatic_exclusion(cycle.name, start, assessment.source)
        if is_excluded:
            continue
        rating = assessment.calibrated_rating
        if not 1 <= rating <= 5:
            continue
        if dimension == 'department':
            label = person.department
        elif dimension in {'function','team','location','gender','employment_category'}:
            label = data.get(dimension)
        elif dimension == 'position_level':
            label = person.position_level
        elif dimension == 'employment_status':
            label = person.employment_status
        elif dimension == 'age_band':
            age = data.get('age')
            birth = data.get('birth_date') or {}
            if age is None and birth.get('precision') == 'day' and birth.get('value'):
                birthday = date.fromisoformat(birth['value'])
                today = date.today()
                age = today.year-birthday.year-((today.month,today.day)<(birthday.month,birthday.day))
            label = band_label(age, bands['age'])
        elif dimension == 'tenure':
            batch = batches.get(snapshots[person.employee_id].batch_id) if person.employee_id in snapshots else None
            reference = batch.created_at.date() if batch and batch.created_at else date.today()
            label = band_label(tenure(start,reference)[0],bands['tenure'])
        else:
            depth, parent, seen = 0, person.manager_employee_id, {person.employee_id}
            while parent in parents and parent not in seen:
                seen.add(parent); depth += 1; parent = parents[parent]
            if parent in seen or parent is not None:
                continue
            label = 'CEO' if depth == 0 else f'Level {depth} below CEO'
        if not isinstance(label, str) or not label.strip():
            continue
        counts = groups.setdefault(label.strip(), [0,0,0,0,0])
        counts[floor(rating + 0.5) - 1] += 1
    return [{"label": label, "counts": counts, "rated_count": sum(counts)}
            for label, counts in sorted(groups.items()) if sum(counts) >= MINIMUM_RATED]
