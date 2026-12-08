"""Optional Workforce OLT flag. Fictional data only.

Agreed rule: "1" means OLT; blank, or no OLT column at all, means not OLT; any other value (including
"0") is rejected. The flag belongs to the individual: it is never inherited and never grants access.
"""
import pytest
from sqlalchemy import select

from app.models import Employee
from app.revised_imports import build_revised_plan, csv_bytes, read_table
from test_prototype import login, pilot  # noqa: F401  (pytest fixture)
from test_revised_imports import commit_preview, files, pdp_rows, request_body, workbook, workforce_rows


def flagged(rows, values):
    """Workforce rows with OLT values by employee ID (others blank)."""
    for row in rows:
        row["OLT"] = values.get(row["User/Employee ID"], "")
    return rows


def plan_for(rows, *, xlsx=False):
    name = "Workforce.xlsx" if xlsx else "Workforce.csv"
    data = workbook(rows) if xlsx else csv_bytes(rows)
    w, wm = read_table(data, name, kind="workforce")
    r, m = read_table(csv_bytes(pdp_rows("2026")), "2026 PDP.csv", kind="pdp")
    plan, _ = build_revised_plan(w, wm, r, m, cycle="2026", weight_unit="fraction")
    return plan


def codes(plan):
    return {issue["code"] for issue in plan.summary()["issues"] if issue["severity"] == "error"}


def test_one_means_olt_and_blank_means_not():
    plan = plan_for(flagged(workforce_rows(), {"000002": "1"}))
    assert plan.summary()["valid"]
    assert {eid: record["olt"] for eid, record in plan.workforce.items()} == {
        "000001": False, "000002": True, "000003": False, "000004": False}   # 000004 reports to 000002: not inherited


def test_numeric_one_in_a_workbook_is_olt():
    rows = flagged(workforce_rows(), {"000003": 1})
    assert plan_for(rows, xlsx=True).workforce["000003"]["olt"] is True


@pytest.mark.parametrize("value", ["0", "Y", "yes", "true", "TRUE", "2", "1.5", "-1", "OLT", "x"])
def test_any_other_value_is_rejected_rather_than_guessed(value):
    plan = plan_for(flagged(workforce_rows(), {"000002": value}))
    assert not plan.summary()["valid"]
    assert "invalid_olt" in codes(plan)


def test_older_extracts_without_the_column_still_import_as_not_olt():
    rows = workforce_rows()
    for row in rows:
        row.pop("OLT")
    plan = plan_for(rows)
    assert plan.summary()["valid"]
    assert not any(record["olt"] for record in plan.workforce.values())


def _upload(client, rows):
    wf, years = files(years=("2026",))
    wf["data"] = csv_bytes(rows)
    return commit_preview(client, request_body(wf, years))


def _olt_by_id(client, params):
    return {e["employee_id"]: e["olt"] for e in client.get("/api/employees", params={**params, "summary": True}).json()}


def test_flag_is_stored_returned_and_replaced_by_the_latest_extract(pilot):
    client, factory = pilot
    login(client)
    result = _upload(client, flagged(workforce_rows(), {"000002": "1"}))
    params = {"cycle_id": result["current_cycle_id"]}
    assert _olt_by_id(client, params) == {"000001": False, "000002": True, "000003": False, "000004": False}
    assert client.get("/api/employees/000002", params=params).json()["olt"] is True
    with factory() as db:
        assert db.get(Employee, "000002").olt is True
    # A later extract without the column is authoritative: nobody is OLT.
    rows = workforce_rows()
    for row in rows:
        row.pop("OLT")
    _upload(client, rows)
    assert not any(_olt_by_id(client, params).values())
    with factory() as db:
        uploaded = [row["User/Employee ID"] for row in rows]
        assert not any(db.scalars(select(Employee.olt).where(Employee.employee_id.in_(uploaded))))


def test_flag_never_changes_who_can_see_or_calibrate(pilot):
    client, factory = pilot
    login(client)
    result = _upload(client, flagged(workforce_rows(), {}))
    params = {"cycle_id": result["current_cycle_id"]}
    assert client.put("/api/prototype/persona-mapping", json={"profile_id": "demo-finance-manager", "employee_id": "000002"}).status_code == 200
    login(client, "demo-finance-manager")
    before = {e["employee_id"]: e["can_calibrate"] for e in client.get("/api/employees", params={**params, "summary": True}).json()}
    login(client)
    _upload(client, flagged(workforce_rows(), {"000001": "1", "000002": "1", "000003": "1"}))
    login(client, "demo-finance-manager")
    rows = client.get("/api/employees", params={**params, "summary": True}).json()
    assert {e["employee_id"]: e["can_calibrate"] for e in rows} == before == {"000004": True}
    assert rows[0]["olt"] is False                                       # 000004 is not inherited from manager 000002
    for hidden in ("000001", "000002", "000003"):                        # OLT people outside the team stay invisible
        assert client.get(f"/api/employees/{hidden}", params=params).status_code == 404
