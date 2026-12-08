"""Shared eligibility and snapshot-based tenure rules."""
from datetime import date
import re
from .models import ReviewDecision

REASONS = {"New hire", "Parental leave", "Other leave", "Other", "Rating standard applied too generously", "Rating standard applied too strictly", "Inconsistent treatment across comparable roles", "Contribution overlooked or overstated", "Too much emphasis on one event or period", "Results and behaviours assessed unevenly", "No rating provided"}
RATIONALE_REASONS = {"", "Underperformance", "Downward comparison", "Upward comparison", "Rating definitions", "Additional evidence", "Assessment correction", "Other", "Rating standard applied too generously", "Rating standard applied too strictly", "Inconsistent treatment across comparable roles", "Contribution overlooked or overstated", "Too much emphasis on one event or period", "Results and behaviours assessed unevenly", "No rating provided"}


def tenure(start, reference):
    if not start:
        return None, None
    start = date.fromisoformat(start)
    months = max(0, (reference.year - start.year) * 12 + reference.month - start.month - (reference.day < start.day))
    return round(max(0, (reference - start).days) / 365.25, 1), months


def automatic_exclusion(cycle_name, start, source):
    year = re.search(r"\b(20\d{2})\b", cycle_name or "")
    if not year or not start or date.fromisoformat(start) < date(int(year[1]), 8, 1):
        return False
    from .pdp_source import expanded_source
    source = expanded_source(source)
    has_plan = any(g.get("name") or g.get("metric") or any(c.get("manager_comment") or c.get("employee_comment") for c in g.get("comments", [])) for g in source.get("goals", []))
    return source.get("overall", {}).get("value") is None and not has_plan


def decision_payload(db, employee_id, cycle, start, source, context=None):
    if not cycle:
        return {}
    decision = context["decisions"].get(employee_id) if context is not None else db.get(ReviewDecision, (cycle.id, employee_id))
    manual = decision is not None and decision.excluded is not None
    excluded = decision.excluded if manual else automatic_exclusion(cycle.name, start, source)
    return {"review_excluded": excluded, "exclusion_reason": (decision.exclusion_reason if manual else "New hire") if excluded else "",
            "exclusion_automatic": excluded and not manual, "rationale_reason": decision.rationale_reason if decision else ""}
