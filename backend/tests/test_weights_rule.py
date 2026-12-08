"""Automatic goal weight rule: fraction files become percentages once; percentages stay. Fictional data only."""
import pytest
from sqlalchemy import select

from app.models import EmployeeAssessment
from app.pdp_source import expanded_source, rounded_self, weighted_self
from app.weights import detect_weight_unit, stored_weight_unit, weight_percent
from test_prototype import login, pilot  # noqa: F401  (pytest fixture)
from test_revised_imports import commit_preview, csv_bytes, files, pdp_rows, request_body


@pytest.mark.parametrize("values, unit", [
    (["0.125", "0.125", "0.25", "0.5"], "fraction"),
    (["0.25", "0.25", "0.25", "0.25", "0"], "fraction"),     # zero (development) weights do not decide
    (["1"], "fraction"),                                      # a single 100% goal written as 1
    (["25", "25", "50"], "percent"),
    (["12.5", "12.5", "25", "50", ""], "percent"),
    (["100"], "percent"),
    (["0.125", "25"], "mixed"),
    ([], "percent"), (["", "0"], "percent"),
])
def test_detects_one_style_per_file(values, unit):
    assert detect_weight_unit(values) == unit


def test_converts_once():
    assert weight_percent("0.125", "fraction") == 12.5
    assert weight_percent("0.25", "fraction") == 25
    assert weight_percent("12.5", "percent") == 12.5
    assert weight_percent("25", "percent") == 25
    assert weight_percent("", "fraction") is None


def _legacy_source(weights, unit="percent", rule=None):
    rows = [{"Section": "Performance", "Goal Key": f"G{i}", "Goal Name": f"Goal {i}", "Weight": w,
             "Self Rating — year-end": "4" if i else "3", "Official Rating — year-end": "3"} for i, w in enumerate(weights)]
    rows.append({"Section": "Overall Rating", "Weight": ""})
    source = {"rows": rows, "weight_unit": unit, "overall": {"value": 3, "status": "rated"}}
    if rule:
        source["weight_unit_rule"] = rule
    return source


def test_existing_fraction_data_recorded_as_percent_is_read_as_fractions_without_a_reupload():
    # Production state before this release: raw 0.125/0.25 stored with the old screen's default "percent".
    source = _legacy_source(["0.125", "0.125", "0.25", "0.5"])
    assert stored_weight_unit(source) == "fraction"
    goals = expanded_source(source)["goals"]
    assert [g["weight"] for g in goals] == [12.5, 12.5, 25, 50]
    assert [g["source_weight"] for g in goals] == ["0.125", "0.125", "0.25", "0.5"]   # raw values preserved


def test_existing_percentage_data_and_new_auto_imports_are_never_multiplied_twice():
    assert [g["weight"] for g in expanded_source(_legacy_source(["12.5", "12.5", "25", "50"]))["goals"]] == [12.5, 12.5, 25, 50]
    # New imports record the detected unit and are trusted as recorded.
    assert [g["weight"] for g in expanded_source(_legacy_source(["0.125", "0.875"], "fraction", "auto"))["goals"]] == [12.5, 87.5]


def test_weighted_self_rating_is_the_same_whichever_style_the_file_used():
    fraction = expanded_source(_legacy_source(["0.2", "0.8"]))
    percent = expanded_source(_legacy_source(["20", "80"]))
    assert weighted_self(fraction) == pytest.approx(weighted_self(percent)) == pytest.approx(3.8)
    assert rounded_self(fraction) == rounded_self(percent) == 4


def test_fraction_file_imports_without_a_format_choice(pilot):
    client, factory = pilot
    login(client)
    wf, years = files(years=("2026",))
    body = request_body(wf, years)
    for year in body["years"]:
        year.pop("weight_unit", None)          # the screen no longer sends a format
    result = commit_preview(client, body)
    goals = client.get("/api/employees/000004", params={"cycle_id": result["current_cycle_id"]}).json()["goals"]
    assert {g["weight"] for g in goals if g["weight"] is not None} == {25}   # raw 0.25 -> 25%, never 0.25% or 2500%
    with factory() as db:
        assessment = db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id == "000004"))
        assert assessment.source["weight_unit"] == "fraction" and assessment.source["weight_unit_rule"] == "auto"


def test_a_file_mixing_fractions_and_percentages_is_rejected_for_correction_upstream(pilot):
    client, _ = pilot
    login(client)
    wf, years = files(years=("2026",))
    rows = pdp_rows()
    rows[0]["Weight"] = "25"                    # the rest are 0.25
    years[0]["data"] = csv_bytes(rows)
    response = client.post("/api/import-runs/preview", json=request_body(wf, years))
    assert response.status_code == 422
    assert "mix fractions" in response.json()["detail"]
