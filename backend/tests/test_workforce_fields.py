"""Workforce field retention through the real revised importer. Fictional data only."""
from sqlalchemy import select

from app.models import Employee, WorkforceSnapshot
from test_prototype import login, pilot  # noqa: F401  (pytest fixture)
from test_revised_imports import commit_preview, csv_bytes, files, request_body, workforce_rows


def upload(client, rows, extra_column=None):
    if extra_column:
        rows = [{**row, extra_column: "unapproved value"} for row in rows]
    wf, years = files(years=("2026",))
    wf["data"] = csv_bytes(rows)
    body = request_body(wf, years)
    preview = client.post("/api/import-runs/preview", json=body)
    assert preview.status_code == 200, preview.text
    result = commit_preview(client, body)
    return preview.json(), result


def test_workforce_email_is_saved_on_employees_kept_in_the_snapshot_and_returned(pilot):
    client, factory = pilot
    login(client)
    rows = workforce_rows()
    target = next(r for r in rows if r["User/Employee ID"] == "000004")
    target["Email"] = "  person.four@example.invalid "
    blank = next(r for r in rows if r["User/Employee ID"] != "000004")
    blank["Email"] = ""
    preview, result = upload(client, rows, extra_column="Favourite Colour")
    # Columns outside the approved mapping are reported, not silently dropped.
    assert preview["years"][0]["provenance"]["workforce"]["ignored_columns"] == ["Favourite Colour"]
    with factory() as db:
        employee = db.get(Employee, "000004")                     # leading zeros preserved
        assert employee.email == "person.four@example.invalid"
        snapshot = db.get(WorkforceSnapshot, "000004").data
        assert snapshot["email"].strip() == "person.four@example.invalid"
        assert "Favourite Colour" not in snapshot and "favourite_colour" not in snapshot
        assert db.get(Employee, blank["User/Employee ID"]).email is None   # blank stays missing
    detail = client.get("/api/employees/000004", params={"cycle_id": result["current_cycle_id"]}).json()
    assert detail["email"].strip() == "person.four@example.invalid"


def test_a_later_upload_updates_email_and_keeps_other_employees(pilot):
    client, factory = pilot
    login(client)
    rows = workforce_rows()
    next(r for r in rows if r["User/Employee ID"] == "000004")["Email"] = "old@example.invalid"
    upload(client, rows)
    rows = workforce_rows()
    next(r for r in rows if r["User/Employee ID"] == "000004")["Email"] = "new@example.invalid"
    upload(client, rows)
    with factory() as db:
        assert db.get(Employee, "000004").email == "new@example.invalid"
        assert db.scalar(select(Employee.employee_id).where(Employee.employee_id == "000001")) == "000001"
