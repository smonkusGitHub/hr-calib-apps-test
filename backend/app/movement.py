"""Rating movement classification, ported from the prototype's framework-free JS."""

from __future__ import annotations

from typing import Literal

Movement = Literal[
    "breakthrough",
    "emerging",
    "fallingStar",
    "liftedToPerforming",
    "performing",
    "sustainedHigh",
    "naturalRegression",
    "sustainedUnderperformer",
    "declined",
]
MOVEMENT_FLAT_BAND = 5


def is_natural_regression(ly: int | None, cy: int | None) -> bool:
    return cy is not None and ly is not None and ly > cy and cy >= 3


def is_emerging_performer(ly: int | None, cy: int | None) -> bool:
    return cy is not None and ly is not None and 3 <= ly < 4 and cy >= 4


def is_sustained_high_performer(ly: int | None, cy: int | None) -> bool:
    return cy is not None and ly is not None and ly >= 4 and cy >= ly


def is_lifted_to_performing(ly: int | None, cy: int | None) -> bool:
    """Last year rated 1 or 2, this year exactly performing (3)."""
    return cy is not None and ly is not None and 1 <= ly <= 2 and cy == 3


def is_sustained_underperformer(ly: int | None, cy: int | None) -> bool:
    """Rated below performing (<3) in both consecutive years."""
    return cy is not None and ly is not None and ly < 3 and cy < 3


def classify_movement(ly: int | None, cy: int | None) -> Movement | None:
    if cy is None:
        return None
    if ly is None:
        return "emerging" if cy >= 4 else "performing" if cy >= 3 else "declined"
    if ly >= 4 and cy <= 2:
        return "fallingStar"
    if is_lifted_to_performing(ly, cy):
        return "liftedToPerforming"
    if ly < 3 and cy >= 4:
        return "breakthrough"
    if is_sustained_underperformer(ly, cy):
        return "sustainedUnderperformer"
    if is_emerging_performer(ly, cy):
        return "emerging"
    if is_sustained_high_performer(ly, cy):
        return "sustainedHigh"
    if cy >= ly:
        return "performing"
    if is_natural_regression(ly, cy):
        return "naturalRegression"
    return "declined"


def _pct(n: int, rated: int) -> float:
    return round(n * 1000 / rated) / 10 if rated else 0.0


def summarize_movement(pairs: list[dict]) -> dict:
    keys = ["breakthrough","emerging","liftedToPerforming","performing","sustainedHigh","naturalRegression","sustainedUnderperformer","fallingStar","declined"]
    counts = dict.fromkeys(keys,0)
    rated = compared = upward = downward = no_rating = 0
    for p in pairs:
        if p.get("excluded") or p.get("cy") is None:
            no_rating += 1
            continue
        category = classify_movement(p.get("ly"),p["cy"])
        rated += 1; counts[category] += 1
        if p.get("ly") is not None:
            compared += 1
            upward += category in {"emerging","breakthrough","liftedToPerforming"} or (category == "sustainedHigh" and p["cy"] > p["ly"])
            downward += category in {"declined","fallingStar"}
    balance = (upward-downward)*100/compared if compared else 0
    verdict = "No data" if not compared else "Improved" if balance >= MOVEMENT_FLAT_BAND else "Declined" if balance <= -MOVEMENT_FLAT_BAND else "Flat"
    return {"rated":rated,"compared":compared,"noRating":no_rating,"total":len(pairs),"counts":counts,"pct":{key:_pct(value,rated) for key,value in counts.items()},"verdict":verdict}


def high_end_density(pairs: list[dict]) -> dict:
    cy_rated = [p for p in pairs if p.get("cy") is not None]
    ly_rated = [p for p in pairs if p.get("ly") is not None]
    cy_high = len([p for p in cy_rated if p["cy"] >= 4])
    ly_high = len([p for p in pairs if (p.get("ly") or 0) >= 4])
    return {
        "thisYearPct": round(cy_high * 1000 / len(cy_rated)) / 10 if cy_rated else 0.0,
        "lastYearPct": round(ly_high * 1000 / len(ly_rated)) / 10 if ly_rated else 0.0,
        "thisYearCount": cy_high,
        "lastYearCount": ly_high,
        "thisYearBase": len(cy_rated),
        "lastYearBase": len(ly_rated),
    }
