"""Read models derived from retained PDP rows; uploaded evidence is stored once."""
from decimal import Decimal


def compact_source(source):
    if "rows" not in source:
        return source
    return {key: value for key, value in source.items() if key not in {"goals", "overall_review"}}


def weighted_self(source):
    """Raw weighted self rating (unrounded), kept for traceability."""
    exact = _weighted_self_exact(source)
    return None if exact is None else float(exact)


def rounded_self(source):
    """Self rating category shown and compared in the app: the complete weighted average is
    calculated first, then the shared category rule applies (.8 or more rounds up, below .8 rounds
    down: 3.73 -> 3, 3.80 -> 4, 4.50 -> 4). Computed in Decimal, never on a float."""
    from .rating_rules import rating_category
    return rating_category(_weighted_self_exact(source))


def _weighted_self_exact(source):
    goals = [g for g in source.get("goals", []) if g.get("evidence_phase") != "midyear" and (g.get("section") or "").casefold() not in {"development", "my development goals"} and g.get("weight") is not None and Decimal(str(g["weight"])) > 0]
    if not goals or any(g.get("self_rating", {}).get("value") is None for g in goals):
        return None
    unique = {}
    for i, goal in enumerate(goals):
        key = (goal['source_key'], goal.get('section'), goal.get('metric')) if goal.get('source_key') else i
        unique.setdefault(key, goal)
    goals = list(unique.values())
    total = sum(Decimal(str(g["weight"])) for g in goals)
    return sum(Decimal(str(g["weight"])) * Decimal(str(g["self_rating"]["value"])) for g in goals) / total


def expanded_source(source):
    if "rows" not in source:
        return source
    from .revised_imports import SECTIONS
    from .weights import stored_weight_unit, weight_percent
    unit = stored_weight_unit(source)
    def rating(text):
        if text in {None, "", "Unrated", "Too New To Rate"}:
            return {"value": None, "status": {"Unrated": "unrated", "Too New To Rate": "too_new_to_rate"}.get(text, "missing")}
        return {"value": float(text), "status": "rated"}
    goals = []
    review = {}
    for row in source["rows"]:
        if row["Section"] == "Overall Rating":
            review = {"employee_comment": row.get("Year-end — employee comment") or None,
                      "reviewer_comment": row.get("Year-end — other reviewer comments") or None,
                      "reviewer_ids": row.get("Year-end — other reviewer IDs") or None}
            continue
        # Converted once from the retained raw value; see weights.py for the agreed input rule.
        weight = weight_percent(row.get("Weight"), unit)
        goals.append({"section": SECTIONS[row["Section"]], "name": row.get("Goal Name") or row["Section"] + " section evidence",
            "metric": row.get("Metric / Description", ""), "category": row.get("Category", ""), "source_key": row["Goal Key"],
            "weight": weight, "source_weight": row.get("Weight"), "weight_unit": unit,
            "self_rating": rating(row.get("Self Rating — year-end")), "official_rating": rating(row.get("Official Rating — year-end")),
            "comment_label": "Reviewer comments", "reviewer_ids": row.get("Year-end — other reviewer IDs") or None,
            "comments": [{"manager_comment": row.get("Year-end — other reviewer comments") or None,
                "employee_comment": row.get("Year-end — employee comment") or None, "comment_owner_id": None}],
            "midyear_employee_comment": row.get("Mid-year — employee section comment") or None,
            "midyear_reviewer_comment": row.get("Mid-year — other reviewer section comments") or None})
    # Mid-year is a read-only presentation, never additional stored extract rows.
    mids = {}
    for row in source["rows"]:
        contributions = mids.setdefault(row["Section"], [])
        for key, target, ids in [("Mid-year — employee section comment", "employee_comment", None),
                ("Mid-year — other reviewer section comments", "manager_comment", row.get("Mid-year — other reviewer IDs"))]:
            if row.get(key):
                comment = {"manager_comment": None, "employee_comment": None, "comment_owner_id": None, "reviewer_ids": ids}
                comment[target] = row[key]
                if comment not in contributions:
                    contributions.append(comment)
    for section, comments in mids.items():
        if comments:
            goals.append({"section": "Mid-Year Assessment", "name": section + " mid-year", "metric": "", "category": section,
                "weight": None, "evidence_phase": "midyear", "comment_label": "Reviewer comments",
                "self_rating": rating(""), "official_rating": rating(""), "comments": comments})
    return {**source, "goals": goals, "overall_review": review}
