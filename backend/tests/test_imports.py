import csv
import io

import pytest

from app.imports import DECIMAL_FIELDS, PDP_REQUIRED, WORKFORCE_FIELDS, WORKFORCE_REQUIRED, build_import_plan


def csv_bytes(rows, headers=None):
    out = io.StringIO(newline="")
    writer = csv.DictWriter(out, fieldnames=headers or list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
    return out.getvalue().encode("utf-8-sig")


def workforce(employee="M", manager=""):
    row = dict.fromkeys(set(WORKFORCE_FIELDS) | set(DECIMAL_FIELDS) |
                        {"Start Date", "Date of Birth", "Contract End Date"}, "")
    row.update({"User/Employee ID": employee, "Manager Employee ID": manager,
                "First Name": "Example", "Last Name": "Employee", "Login Email": f"{employee}@example.invalid",
                "Start Date": "01/02/2020", "Date of Birth": "Jan 1990", "Department": "Workforce team"})
    return row


def pdp(employee="M", **updates):
    row = dict.fromkeys(sorted(PDP_REQUIRED), "")
    row.update({"Employee User ID": employee, "Section Name": "My Performance Goals", "Goal Name": "Deliver a goal",
                "Goal Metric": "A measurable outcome", "Goal Weight": "12.5", "Overall Goal Rating": "3",
                "Calculated Overall Goal Rating": "3.25", "Goal Self Rating": "Too New To Rate",
                "Goal Official Rating": "Unrated", "Employee Comment": "Actual self assessment",
                "Manager Comment": "Actual manager evidence"})
    row.update(updates)
    return row


def test_generated_import_dry_run_reconciles_without_exposing_records():
    from import_fixtures import imported_fixture
    plan = build_import_plan(*imported_fixture(), cycle="2026")
    assert plan.counts["workforce_employees"] == 10
    assert plan.counts["matched_employees"] == 9
    assert plan.counts["pdp_only_employees"] == 2
    assert plan.counts["workforce_only_employees"] == 1
    assert not plan.summary()["valid"]
    assert "workforce" not in plan.summary() and "assessments" not in plan.summary()
    assert all("role" not in record and "tenant_id" not in record for record in plan.workforce.values())


def test_preserves_real_comments_statuses_weights_and_nullable_history():
    plan = build_import_plan(csv_bytes([workforce()]), csv_bytes([pdp()]), cycle="2026")
    assert plan.summary()["valid"]
    assessment = plan.assessments["M"]
    assert assessment["overall"] == {"value": 3, "status": "rated"}
    assert "last_year_rating" not in assessment
    goal = assessment["goals"][0]
    assert goal["comments"][0]["manager_comment"] == "Actual manager evidence"
    assert goal["comments"][0]["employee_comment"] == "Actual self assessment"
    assert goal["self_rating"] == {"value": None, "status": "too_new_to_rate"}
    assert goal["official_rating"] == {"value": None, "status": "unrated"}
    assert str(goal["weight"]) == "12.5"
    assert plan.workforce["M"]["birth_date"] == {"value": "1990-01", "precision": "month"}


def test_minimal_workforce_does_not_require_pay_birth_dates_or_login_identity():
    row = {key: value for key, value in workforce().items() if key in WORKFORCE_REQUIRED}
    plan = build_import_plan(csv_bytes([row]), csv_bytes([pdp()]), cycle="2024")
    assert plan.summary()["valid"]
    assert plan.workforce["M"]["birth_date"] is None
    assert plan.workforce["M"]["login_email"] is None


@pytest.mark.parametrize("mutate,code", [
    (lambda rows: rows.append(rows[0].copy()), "missing_or_duplicate_employee_id"),
    (lambda rows: rows[0].update({"Manager Employee ID": "unknown"}), "manager_not_in_workforce"),
    (lambda rows: rows[0].update({"Manager Employee ID": "M"}), "hierarchy_cycle"),
    (lambda rows: rows[0].update({"FTE": "NaN"}), "invalid_workforce_number"),
    (lambda rows: rows[0].update({"Start Date": "nonsense"}), "invalid_date"),
])
def test_blocks_unsafe_workforce(mutate, code):
    rows = [workforce()]
    mutate(rows)
    plan = build_import_plan(csv_bytes(rows), csv_bytes([pdp()]), cycle="2026")
    assert not plan.summary()["valid"]
    assert code in {issue["code"] for issue in plan.issues}


def test_blocks_conflicting_goal_and_overall_ratings():
    rows = [pdp(), pdp(**{"Goal Official Rating": "4", "Overall Goal Rating": "4"})]
    plan = build_import_plan(csv_bytes([workforce()]), csv_bytes(rows), cycle="2026")
    assert {i["code"] for i in plan.issues} >= {"conflicting_goal_rows", "conflicting_overall_rating"}


def test_currency_format_and_multiple_goal_comment_owners():
    row = workforce()
    row["Gross Amount"] = "$123,456.78"
    row["Full Time Fixed Salary"] = "$-"
    comments = [pdp(**{"Comment Owner User ID": "owner1"}),
                pdp(**{"Comment Owner User ID": "owner2", "Manager Comment": "Second contribution"})]
    plan = build_import_plan(csv_bytes([row]), csv_bytes(comments), cycle="2026")
    assert plan.summary()["valid"]
    assert str(plan.workforce["M"]["gross_amount"]) == "123456.78"
    assert plan.workforce["M"]["full_time_fixed_salary"] is None
    goals = plan.assessments["M"]["goals"]
    assert len(goals) == 1
    assert len(goals[0]["comments"]) == 2
    assert goals[0]["comments"][1]["comment_owner_id"] == "owner2"


def test_normalizes_header_typo_and_spaces_and_blocks_malformed_files():
    row = workforce()
    row["First Na,e"] = row.pop("First Name")
    row[" Gross Amount "] = row.pop("Gross Amount")
    assert build_import_plan(csv_bytes([row]), csv_bytes([pdp()]), cycle="2026").summary()["valid"]
    with pytest.raises(ValueError, match="review cycle"):
        build_import_plan(csv_bytes([row]), csv_bytes([pdp()]), cycle="")
    with pytest.raises(ValueError, match="Missing columns"):
        build_import_plan(b"id\nM\n", csv_bytes([pdp()]), cycle="2026")
    with pytest.raises(ValueError, match="Duplicate CSV headers"):
        build_import_plan(b"id,id\n1,2\n", csv_bytes([pdp()]), cycle="2026")
