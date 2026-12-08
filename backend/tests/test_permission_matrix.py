"""Permission gaps not covered elsewhere: view-only writes, saved-view reads, and uploads vs accounts.

Fictional data only. Fixture hierarchy: CEO -> M -> A -> B, M -> H, CEO -> OTHER -> C.
"""
from sqlalchemy import select

from app import prototype
from app.models import AppUser, Employee
from test_access import ids, new_session, workspace  # noqa: F401  (pytest fixture)
from test_prototype import login, pilot  # noqa: F401  (pytest fixture)


def test_view_only_hr_cannot_change_rating_rationale_reason_or_eligibility(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    assert client.put(f"/api/admin/users/{users['hr'].id}/teams",
                      json={"manager_employee_id": "M", "can_calibrate": False}).status_code == 200
    before = db.get(Employee, "A")
    rating, rationale = before.rating_overall_calibrated, before.rationale
    current["user"] = users["hr"]
    rows = {row["employee_id"]: row for row in client.get("/api/employees").json()}
    assert set(rows) == {"A", "B"} and rows["A"]["can_calibrate"] is False
    for response in (
        client.patch("/api/employees/A/calibration", json={"rationale": "View-only edit attempt"}),
        client.patch("/api/employees/A/calibration", json={"calibrated_rating": 5}),
        client.patch("/api/employees/A/calibration", json={"rationale_reason": "Other"}),
        client.put("/api/employees/A/eligibility", json={"excluded": True, "reason": "New hire"}),
        client.post("/api/employees/A/revert"),
    ):
        assert response.status_code == 404, response.text
    db.expire_all()
    after = db.get(Employee, "A")
    assert (after.rating_overall_calibrated, after.rationale) == (rating, rationale)


def test_a_saved_view_cannot_be_read_by_someone_outside_it(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)  # owned by the manager of M
    current["user"] = users["other"]
    for path in (f"/api/employees?session_id={session_id}", f"/api/employees/A?session_id={session_id}",
                 f"/api/sessions/{session_id}/exclusions", f"/api/sessions/{session_id}/candidates",
                 f"/api/metrics/movement?session_id={session_id}"):
        assert client.get(path).status_code == 404, path
    assert session_id not in {row["id"] for row in client.get("/api/sessions").json()}


def test_uploading_workforce_and_pdp_never_changes_application_accounts(pilot):
    client, factory = pilot
    login(client)
    with factory() as db:
        before = sorted((u.id, u.role, u.active, u.employee_id, u.object_id) for u in db.scalars(select(AppUser)))
    workforce, pdp = prototype.fixture("base")
    preview = client.post("/api/imports/preview", json={"workforce_csv": workforce.decode(), "pdp_csv": pdp.decode(), "cycle": "2026"})
    assert preview.status_code == 200, preview.text
    assert client.post(f"/api/imports/{preview.json()['id']}/commit", json={"activate": True}).status_code == 200
    with factory() as db:
        after = sorted((u.id, u.role, u.active, u.employee_id, u.object_id) for u in db.scalars(select(AppUser)))
    assert after == before
