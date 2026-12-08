"""Goal weight input rule (agreed with HR; administrators no longer choose a format).

Assumption about the PDP extract: one file uses one weight style.
  * If every non-zero weight in the file is between 0 and 1, the file uses fractions: 0.125 -> 12.5%.
  * Otherwise weights are percentages: 25 -> 25%, 12.5 -> 12.5%.
  * A file mixing fractions (below 1) with percentages (above 1) is rejected for correction upstream.
Zero weights (for example unweighted development goals) do not decide the style.
Conversion happens exactly once, when a weight is read from the stored raw value; raw values are kept.
"""
from collections.abc import Iterable
from decimal import Decimal, InvalidOperation
from typing import Literal

WeightUnit = Literal["percent", "fraction"]


def _number(value: object) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        number = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        return None
    return number if number.is_finite() else None


def detect_weight_unit(values: Iterable[object]) -> WeightUnit | Literal["mixed"]:
    """Weight style for a set of raw weights (a whole PDP file, or one employee's legacy rows)."""
    nonzero = [n for n in (_number(v) for v in values) if n is not None and n > 0]
    if not nonzero:
        return "percent"
    if all(n <= 1 for n in nonzero):
        return "fraction"
    if any(n < 1 for n in nonzero):
        return "mixed"
    return "percent"


def weight_percent(raw: object, unit: str | None) -> float | None:
    """Percentage points for one raw weight under the file's unit, converted once."""
    number = _number(raw)
    if number is None:
        return None
    return float(number * 100) if unit == "fraction" else float(number)


def stored_weight_unit(source: dict) -> str | None:
    """Unit for a stored assessment. Imports from this release record `weight_unit_rule: "auto"` and are
    trusted as recorded. Older imports always recorded "percent" (the old screen never asked), so their
    unit is re-derived from the employee's own retained raw weights with the same rule."""
    recorded = source.get("weight_unit")
    if source.get("weight_unit_rule") == "auto" or "rows" not in source:
        return recorded
    detected = detect_weight_unit(row.get("Weight") for row in source["rows"] if row.get("Section") != "Overall Rating")
    return recorded if detected == "mixed" else detected
