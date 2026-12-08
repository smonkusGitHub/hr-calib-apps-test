"""Shared rating-category rule for decimal scores (prior-year ratings, weighted self ratings).

Agreed rule (replaces the earlier .8 rule): half-up at .5 on the exact score, clamped to 1-5.
    1 = below 1.5, 2 = 1.5 to below 2.5, 3 = 2.5 to below 3.5, 4 = 3.5 to below 4.5, 5 = 4.5 and above.
    3.73 -> 4 (Advancing), 3.49 -> 3 (Performing), 2.45 -> 2 (Varying), 4.50 -> 5 (Role modelling), 0.5 -> 1.
The exact value is compared; it is never pre-rounded to one decimal place first.
Raw scores and source evidence are never changed; this only derives the whole-number category.
The current official reviewer rating is already a whole number and is not passed through here.
"""
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

LOWEST_CATEGORY, HIGHEST_CATEGORY = 1, 5
RATING_LABELS = {1: "Underperforming", 2: "Varying", 3: "Performing", 4: "Advancing", 5: "Role modelling"}


def rating_category(value: object) -> int | None:
    """Whole rating category for a score, computed in Decimal so 3.5 is never read as 3.4999…"""
    if value is None or isinstance(value, bool):
        return None
    try:
        number = value if isinstance(value, Decimal) else Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    if not number.is_finite():
        return None
    # Absorb binary-float noise (3.4999999999999996 from a float sum) without moving real values like 3.49.
    number = min(Decimal(HIGHEST_CATEGORY + 1), max(Decimal(0), number)).quantize(Decimal("1E-9"), rounding=ROUND_HALF_UP)
    category = int(number.to_integral_value(rounding=ROUND_HALF_UP))
    return min(HIGHEST_CATEGORY, max(LOWEST_CATEGORY, category))


def rating_description(value: object) -> str | None:
    """Score with its derived description, e.g. "3.5 – Advancing", "3.49 – Performing", "4 – Advancing"."""
    category = rating_category(value)
    if category is None:
        return None
    number = value if isinstance(value, Decimal) else Decimal(str(value))
    text = format(number.normalize(), "f") if number == number.to_integral_value() else format(number, "f").rstrip("0")
    label = RATING_LABELS.get(category)
    return f"{text} – {label}" if label else text
