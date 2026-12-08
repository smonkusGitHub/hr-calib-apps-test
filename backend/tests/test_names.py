import pytest

from app.imports import clean_name, display_name
from app.models import Employee, WorkforceSnapshot
from app.revised_imports import csv_bytes
from app.seed import initials, short_name
from test_prototype import pilot, login  # noqa: F401  (pilot is a fixture)
from test_revised_imports import workforce_rows, files, request_body, preview


@pytest.mark.parametrize("name, short, expected_initials", [
    ("Mary  Ann Smith", "Mary A.", "MA"),
    ("Mary Smith ", "Mary S.", "MS"),
    ("Li\xa0Wei", "Li W.", "LW"),
    ("Cher", "Cher", "C"),
    ("", "", ""),
    ("Anne-Marie O'Brien", "Anne-Marie O.", "AO"),
    ("Zo\xeb M\xfcller", "Zo\xeb M.", "ZM"),
])
def test_short_name_and_initials_tolerate_real_world_names(name, short, expected_initials):
    assert short_name(name) == short
    assert initials(name) == expected_initials


@pytest.mark.parametrize("first, last, expected", [
    ("Mary  Ann", "Smith ", "Mary Ann Smith"),
    (" Li\xa0", "\xa0Wei", "Li Wei"),
    (None, "Smith", "Smith"),
    ("Cher", "", "Cher"),
    ("", None, ""),
])
def test_display_name_trims_collapses_and_leaves_no_stray_space(first, last, expected):
    assert display_name(first, last) == expected


def test_clean_name_collapses_any_whitespace_run():
    assert clean_name("  Mary \xa0 Ann\t") == "Mary Ann"
    assert clean_name(None) == ""


def test_import_normalises_names_and_employee_list_loads(pilot):
    client, factory = pilot
    login(client)
    rows = workforce_rows()
    # '000004' is the only person with a PDP in the fixture. Double space inside the first
    # name used to raise IndexError in short_name and fail the whole employee list.
    rows[3]["First Name"] = "Mary  Ann"
    rows[3]["Last Name"] = "Smith "
    _, reviews = files()
    workforce = {"name": "Workforce.csv", "data": csv_bytes(rows)}
    result = preview(client, request_body(workforce, reviews))
    response = client.post(f"/api/import-runs/{result['id']}/commit", json={"acknowledge_warnings": True})
    assert response.status_code == 200, response.text

    listing = client.get("/api/employees")
    assert listing.status_code == 200, listing.text
    person = next(row for row in listing.json() if row["employee_id"] == "000004")
    assert person["employee_name"] == "Mary Ann Smith"
    assert person["short_name"] == "Mary A."
    assert person["initials"] == "MA"

    with factory() as db:
        assert db.get(Employee, "000004").employee_name == "Mary Ann Smith"
        snapshot = db.get(WorkforceSnapshot, "000004").data
        assert snapshot["first_name"] == "Mary Ann" and snapshot["last_name"] == "Smith"
