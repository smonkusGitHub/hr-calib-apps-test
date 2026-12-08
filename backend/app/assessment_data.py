"""Cycle-aware display of imported evidence, never generated substitute values."""
from datetime import date
from fastapi import HTTPException
from sqlalchemy import select

from .models import AppDataState, Employee, EmployeeAssessment, PrototypeAssessment, ReviewCycle, WorkforceSnapshot, ImportBatch, ReviewDecision
from .config import settings
from .imports import RESTRICTED_WORKFORCE_KEYS, numeric_rating


def selected_cycle(db, cycle_id=None):
    if cycle_id:
        cycle = db.get(ReviewCycle, cycle_id)
        if not cycle:
            raise HTTPException(404, "Review cycle not found")
        return cycle
    state = db.get(AppDataState, 1)
    return db.get(ReviewCycle, state.active_cycle_id) if state and state.active_cycle_id else None


def assessment_for(db, employee_id, cycle_id=None):
    cycle = selected_cycle(db, cycle_id)
    return db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id == employee_id,
        EmployeeAssessment.cycle_id == cycle.id)) if cycle else None


def display_context(db, employee_ids, cycle_id=None, *, include_evidence=True):
    cycle = selected_cycle(db, cycle_id)
    cycle_ids = {c for c in (cycle.id if cycle else None, cycle.previous_cycle_id if cycle else None) if c}
    from .category_bands import read_bands
    return {"visible_ids": set(employee_ids), "bands": read_bands(db), "cycle": cycle, "include_evidence": include_evidence,
        "batches": {r.id: r for r in db.scalars(select(ImportBatch))},
        "decisions": {r.employee_id: r for r in db.scalars(select(ReviewDecision).where(ReviewDecision.cycle_id == cycle.id, ReviewDecision.employee_id.in_(employee_ids)))} if cycle else {},
        "prototype": {r.employee_id: r for r in db.scalars(select(PrototypeAssessment).where(PrototypeAssessment.employee_id.in_(employee_ids)))} if settings.prototype_mode else {},
        "previous": db.get(ReviewCycle, cycle.previous_cycle_id) if cycle and cycle.previous_cycle_id else None,
        "workforce": {r.employee_id: r for r in db.scalars(select(WorkforceSnapshot).where(WorkforceSnapshot.employee_id.in_(employee_ids)))},
        "assessments": {(r.employee_id, r.cycle_id): r for r in db.scalars(select(EmployeeAssessment).where(
            EmployeeAssessment.employee_id.in_(employee_ids), EmployeeAssessment.cycle_id.in_(cycle_ids)))},
        "parents": dict(db.execute(select(Employee.employee_id, Employee.manager_employee_id)).all())}


def join_comments(goal, key):
    values = [c[key] for c in goal["comments"] if c.get(key)]
    if goal.get("evidence_phase") == "midyear":
        values = list(dict.fromkeys(values))
    return "\n\n".join(values) or None


def goal_payload(goal):
    return {"objective_name": goal["name"], "section": goal["section"], "metric": goal["metric"],
        "category": goal["category"], "weight": goal["weight"], "comment_label": goal.get("comment_label"),
        "rating": goal["official_rating"]["value"], "rating_status": goal["official_rating"]["status"],
        "self_rating": goal["self_rating"]["value"], "self_rating_status": goal["self_rating"]["status"],
        "comments": join_comments(goal, "manager_comment"), "self_comment": join_comments(goal, "employee_comment"),
        "contributions": [{"manager_comment": c["manager_comment"], "employee_comment": c["employee_comment"]}
                          for c in goal["comments"]]}


def imported_payload(db, emp, payload, cycle_id=None, context=None):
    workforce = context["workforce"].get(emp.employee_id) if context is not None else db.get(WorkforceSnapshot, emp.employee_id)
    cycle = context["cycle"] if context is not None else selected_cycle(db, cycle_id)
    # Explicit imported cycles must not display legacy demo assessments for a missing person.
    if not workforce and not cycle:
        return payload
    assessment = (context["assessments"].get((emp.employee_id, cycle.id)) if context is not None else
                  assessment_for(db, emp.employee_id, cycle.id)) if cycle else None
    source = assessment.source if assessment else {"overall": {"value": None, "status": "missing"}, "calculated": None, "goals": []}
    from .pdp_source import expanded_source, rounded_self, weighted_self
    from .rating_rules import rating_category
    source = expanded_source(source)
    include_evidence = context is None or context.get("include_evidence", True)
    goals = [goal_payload(goal) for goal in source["goals"]] if include_evidence else []
    payload.update(review_cycle=cycle.name if cycle else None, rating_overall_current=source["overall"]["value"],
        rating_overall_calibrated=assessment.calibrated_rating if assessment else None,
        rationale=assessment.rationale if assessment else "", source_rating_status=source["overall"]["status"],
        calculated_rating=numeric_rating(source.get("calculated")), unadjusted_rating=numeric_rating(source.get("unadjusted")), goals=goals,
        objectives=[g for g in goals if g["section"] == "My Performance Goals"],
        review_required=assessment.review_required if assessment else False,
        historical_pdp=None, rating_overall_last_year=None, rating_last_year_category=None, leader_rating_last_year=None, self_rating_last_year=None, previous_cycle=None, overall_summary_comments=None,
        self_overall=None, self_values=None, self_team=None, rating_values=None, comments_values=None,
        rating_team_leadership=None, comments_team_leadership=None)
    if source.get("overall_review"):
        review = source["overall_review"]
        payload["overall_summary_comments"] = review.get("reviewer_comment") if include_evidence else None
        payload["self_overall"] = review.get("employee_comment") if include_evidence else None
        payload["overall_comment_label"] = "Reviewer overall comment"
        payload["calculated_self_rating"] = weighted_self(source)
        payload["self_rating_overall"] = payload["calculated_self_rating"]
        payload["self_rating_rounded"] = rounded_self(source)
        payload["official_rating_overall"] = numeric_rating(source.get("calculated"))
    for section, rating_key, manager_key, self_key in [
        ("My Values Goal", "rating_values", "comments_values", "self_values"),
        ("My Team Goal", "rating_team_leadership", "comments_team_leadership", "self_team"),
        ("My Leadership Goal", "rating_team_leadership", "comments_team_leadership", "self_team")]:
        group = [g for g in source["goals"] if g["section"] == section]
        if group:
            ratings = {g["official_rating"]["value"] for g in group}
            payload[rating_key] = next(iter(ratings)) if len(ratings) == 1 else None
            if include_evidence:
                payload[manager_key] = "\n\n".join(value for g in group if (value := join_comments(g, "manager_comment"))) or None
                payload[self_key] = "\n\n".join(value for g in group if (value := join_comments(g, "employee_comment"))) or None
    if cycle and cycle.previous_cycle_id:
        previous = context["previous"] if context is not None else db.get(ReviewCycle, cycle.previous_cycle_id)
        prior = context["assessments"].get((emp.employee_id, previous.id)) if context is not None else assessment_for(db, emp.employee_id, previous.id)
        payload["previous_cycle"] = previous.name
        payload["rating_overall_last_year"] = prior.calibrated_rating if prior else None
        # Raw prior-year score stays as recorded; its category uses the shared .8 rule (3.73 -> 3, 3.8 -> 4).
        payload["rating_last_year_category"] = rating_category(prior.calibrated_rating) if prior else None
        if prior:
            payload["leader_rating_last_year"] = numeric_rating(prior.source.get("calculated"))
            payload["self_rating_last_year"] = weighted_self(expanded_source(prior.source))
            payload["self_rating_last_year_rounded"] = rounded_self(expanded_source(prior.source))
            if include_evidence:
                prior_source = expanded_source(prior.source)
                review = prior_source.get("overall_review") or {}
                payload["historical_pdp"] = {
                    "cycle": previous.name, "overall": prior.calibrated_rating,
                    "calculated": numeric_rating(prior_source.get("calculated")), "self_weighted": weighted_self(prior_source),
                    "self_weighted_rounded": rounded_self(prior_source),
                    "reviewer_comment": review.get("reviewer_comment"), "employee_comment": review.get("employee_comment"),
                    "goals": [goal_payload(goal) for goal in prior_source.get("goals", [])],
                }
    if workforce:
        data = workforce.data
        # pay_grade is deliberately not returned: it is restricted pay data (see workforce_details below).
        payload["profile_fields"] = {key: data.get(key) for key in ("first_name", "last_name", "cost_centre", "cost_centre_code") if data.get(key) is not None and key not in RESTRICTED_WORKFORCE_KEYS}
        payload.update({key: data.get(key) for key in ["function", "team", "location", "employment_category", "fte", "reportable_fte", "position_id", "manager_position_id"]})
        payload["start_date"] = (data.get("start_date") or {}).get("value")
        payload["contract_end_date"] = (data.get("contract_end_date") or {}).get("value")
        start = payload["start_date"]
        batch = context["batches"].get(workforce.batch_id) if context is not None else db.get(ImportBatch, workforce.batch_id)
        reference = batch.created_at.date() if batch and batch.created_at else date.today()
        from .review_rules import tenure
        payload["tenure_years"], payload["tenure_months"] = tenure(start, reference)
        payload["tenure_as_of"] = reference.isoformat()
        from .seed import tenure_band
        payload["tenure_band"] = tenure_band(payload["tenure_years"])
        parents = context["parents"] if context is not None else dict(db.execute(select(Employee.employee_id, Employee.manager_employee_id)).all())
        depth, parent, visited = 0, emp.manager_employee_id, {emp.employee_id}
        while parent in parents and parent not in visited:
            visited.add(parent); depth += 1; parent = parents[parent]
        payload["depth"] = depth
        payload["depth_label"] = "4+" if depth >= 4 else str(depth)
        birth = data.get("birth_date")
        birthday = date.fromisoformat(birth["value"]) if birth and birth.get("precision") == "day" else None
        today = date.today()
        payload["age"] = data.get("age")
        if payload["age"] is None and birthday:
            payload["age"] = today.year - birthday.year - ((today.month, today.day) < (birthday.month, birthday.day))
        payload["gender"] = data.get("gender")
        payload["email"] = data.get("email")
        # Deferred details carry only what the UI shows. Date of birth, pay and login email are
        # restricted: they stay server-side and are never sent to the browser (privacy; SSO guide
        # "remove restricted fields before returning data"). Age is derived above.
        payload["workforce_details"] = {key: data.get(key) for key in [
            "cost_centre", "cost_centre_code", "email"] if key not in RESTRICTED_WORKFORCE_KEYS} if include_evidence else None
    from .review_rules import decision_payload
    payload.update(decision_payload(db, emp.employee_id, cycle, payload.get("start_date"), source, context))
    return payload
