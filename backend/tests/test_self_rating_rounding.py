"""Weighted self rating: full weighted average first, then the shared category rule
(half-up at .5 on the exact average, clamped to 1-5) gives the whole rating.

The raw average is kept alongside for traceability. Fictional goal data only.
"""
import pytest

from app.pdp_source import rounded_self, weighted_self
from test_prototype import login, pilot  # noqa: F401  (pytest fixture)
from test_revised_imports import commit_preview, csv_bytes, files, pdp_rows, request_body


def goals(*pairs, development=None):
    rows = [{"weight": w, "self_rating": {"value": r}, "section": "My Performance Goals"} for w, r in pairs]
    if development is not None:
        rows.append({"weight": 50, "self_rating": {"value": development}, "section": "My Development Goals"})
    return {"goals": rows}


@pytest.mark.parametrize("pairs, raw, rounded", [
    (((50, 3), (50, 4)), 3.5, 4),                     # exactly .5 rounds up
    (((51, 3), (49, 4)), 3.49, 3),                    # just below .5 rounds down
    (((20, 3), (80, 4)), 3.8, 4),
    (((27, 3), (73, 4)), 3.73, 4),                    # 3.73 -> 4 Advancing
    (((55, 2), (45, 3)), 2.45, 2),                    # 2.45 is below 2.5; never pre-rounded to 2.5
    (((90, 2), (10, 3)), 2.1, 2),
    (((1, 4), (1, 5)), 4.5, 5),                       # 4.50 -> 5 Role modelling
    (((25, 2), (25, 3), (50, 3)), 2.75, 3),
    (((1, 3), (1, 3), (1, 4)), 10 / 3, 3),            # 3.333...
    (((1, 4), (1, 5), (1, 5), (1, 5), (1, 5)), 4.8, 5),
])
def test_rounds_the_complete_weighted_average_half_up(pairs, raw, rounded):
    source = goals(*pairs)
    assert weighted_self(source) == pytest.approx(raw)
    assert rounded_self(source) == rounded


def test_rounding_uses_exact_decimals_not_binary_floats():
    # In binary floats 0.1/0.2/0.2 weights can land on 3.4999...; Decimal keeps exactly 3.5 -> 4.
    assert rounded_self(goals((0.1, 3), (0.2, 3), (0.2, 3), (0.5, 4))) == 4   # exactly 3.5 -> 4
    assert rounded_self(goals((0.5, 3), (0.5, 4))) == 4                       # exactly 3.5 -> 4
    assert rounded_self(goals((0.6, 3), (0.4, 4))) == 3                       # exactly 3.4 -> 3


def test_development_goals_are_excluded_and_missing_ratings_give_no_rating():
    assert rounded_self(goals((20, 3), (80, 4), development=1)) == 4   # 3.8 without the development goal
    assert rounded_self({"goals": [{"weight": 50, "self_rating": {"value": None}, "section": "My Performance Goals"}]}) is None
    assert rounded_self({"goals": []}) is None


@pytest.mark.parametrize("prior_self, rounded_last_year", [("3.5", 4), ("3.49", 3), ("2.45", 2), ("4.5", 5)])
def test_api_returns_rounded_self_ratings_alongside_the_raw_averages(pilot, prior_self, rounded_last_year):
    client, _ = pilot
    login(client)
    wf, years = files()
    prior = pdp_rows("2025")
    prior[0]["Self Rating — year-end"] = prior_self
    years[0]["data"] = csv_bytes(prior)
    result = commit_preview(client, request_body(wf, years))
    params = {"cycle_id": result["current_cycle_id"]}
    detail = client.get("/api/employees/000004", params=params).json()
    summary = next(e for e in client.get("/api/employees", params={**params, "summary": True}).json()
                   if e["employee_id"] == "000004")
    for person in (detail, summary):
        # Raw averages are kept for traceability; the rounded whole ratings sit beside them.
        assert person["self_rating_last_year"] == float(prior_self)
        assert person["self_rating_last_year_rounded"] == rounded_last_year
        assert person["calculated_self_rating"] == 4 and person["self_rating_rounded"] == 4
    assert detail["historical_pdp"]["self_weighted"] == float(prior_self)
    assert detail["historical_pdp"]["self_weighted_rounded"] == rounded_last_year
