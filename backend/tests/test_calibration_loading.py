"""Regression: an accepted employee name must never fail the whole employee list.

Uses the real staged importer with fictional synthetic data only.
"""
import csv
import io

import pytest

from app import prototype
from app.seed import initials, short_name
from test_prototype import login, pilot  # noqa: F401  (pytest fixture)


def _with_first_name(workforce: bytes, employee_id: str, first_name: str) -> bytes:
    rows = list(csv.DictReader(io.StringIO(workforce.decode())))
    for row in rows:
        if row["User/Employee ID"] == employee_id:
            row["First Name"] = first_name
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue().encode()


@pytest.mark.parametrize("name, expected", [
    ("Jane Smith", "Jane S."),
    ("Mary  Ann Smith", "Mary A."),          # repeated internal space (previously IndexError)
    ("Jane\tSmith", "Jane S."),              # tab
    ("Jane Smith", "Jane S."),          # non-breaking space from a spreadsheet
    (" Jane Smith ", "Jane S."),
    ("Cher", "Cher"),
    ("", ""),
    ("   ", ""),
])
def test_short_name_tolerates_any_whitespace(name, expected):
    assert short_name(name) == expected


def test_initials_tolerate_any_whitespace():
    assert initials("Mary  Ann Smith") == "MA"
    assert initials("Jane Smith") == "JS"
    assert initials("   ") == ""


def test_employee_list_loads_when_an_imported_name_has_repeated_spaces(pilot):
    client, factory = pilot
    login(client)
    workforce, pdp = prototype.fixture("base")
    rows = list(csv.DictReader(io.StringIO(workforce.decode())))
    # A reporting employee (not the CEO) so manager and HR scopes include them.
    target = next(row for row in rows if row["Manager Employee ID"] and row["Manager Employee ID"] != rows[0]["User/Employee ID"])
    workforce = _with_first_name(workforce, target["User/Employee ID"], "Mary  Ann")
    preview = client.post("/api/imports/preview", json={"workforce_csv": workforce.decode(), "pdp_csv": pdp.decode(), "cycle": "2026"})
    assert preview.status_code == 200, preview.text
    batch = preview.json()
    assert client.post(f"/api/imports/{batch['id']}/commit", json={"activate": True}).status_code == 200

    for summary in (True, False):
        response = client.get("/api/employees", params={"summary": summary})
        assert response.status_code == 200, response.text
        row = next(r for r in response.json() if r["employee_id"] == target["User/Employee ID"])
        # The importer (PR #14) collapses repeated spaces in stored names; the list must still load.
        assert row["employee_name"].startswith("Mary Ann ")
        assert row["short_name"] == "Mary A."

    detail = client.get(f"/api/employees/{target['User/Employee ID']}")
    assert detail.status_code == 200, detail.text

    # Every authorised persona loads its own population (Calibrate and Curve use the same list).
    for profile in ("demo-finance-manager", "demo-member-manager", "demo-hr-partner"):
        login(client, profile)
        for summary in (True, False):
            response = client.get("/api/employees", params={"summary": summary})
            assert response.status_code == 200, (profile, response.text)
        assert client.get("/api/curve/benchmarks").status_code == 200, profile
