"""Access screen flows: full-population employee search, persisted saves, HR team grants.

Fictional data only. Fixture hierarchy: CEO -> M -> A -> B, M -> H, CEO -> OTHER -> C.
"""
from uuid import uuid4

from sqlalchemy import select

from app.models import AccessAudit, AppUser, Employee, TeamGrant
from app.seed import generate_records
from test_access import TENANT, ids, workspace  # noqa: F401  (pytest fixture)


def add_population(db, count=650):
    template = generate_records()[0]
    template.pop("objectives")
    for i in range(count):
        db.add(Employee(**{**template, "employee_id": f"9{i:05d}", "employee_name": f"Person{i:04d} Fictional",
                           "manager_employee_id": "OTHER", "active": i != 7}))
    db.commit()


def test_people_search_covers_the_whole_active_population_and_reports_the_total(workspace):
    client, db, users, current, app = workspace
    add_population(db)
    current["user"] = users["admin"]
    everyone = client.get("/api/admin/people").json()
    assert everyone["total"] == 7 + 649          # fixture's 7 + 650 synthetic, minus 1 inactive
    assert len(everyone["people"]) == 25          # a page of results, never a 649-option dropdown
    # Anyone in the population can be found by name or employee ID, including far down the list.
    assert [p["employee_id"] for p in client.get("/api/admin/people", params={"q": "Person0612"}).json()["people"]] == ["900612"]
    assert [p["name"] for p in client.get("/api/admin/people", params={"q": "900640"}).json()["people"]] == ["Person0640 Fictional"]
    # Every word must match (any order); inactive employees are never offered.
    assert client.get("/api/admin/people", params={"q": "fictional person0499"}).json()["total"] == 1
    assert client.get("/api/admin/people", params={"q": "Person0007"}).json()["total"] == 0
    # Wildcards in the search box are literal text, not "match everything".
    assert client.get("/api/admin/people", params={"q": "%"}).json()["total"] == 0
    assert client.get("/api/admin/people", params={"q": "_"}).json()["total"] == 0


def test_manager_only_search_offers_only_people_with_current_reports(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    found = {p["employee_id"] for p in client.get("/api/admin/people", params={"managers_only": True}).json()["people"]}
    assert found == {"CEO", "M", "A", "OTHER"}


def test_people_search_is_administrator_only(workspace):
    client, db, users, current, app = workspace
    for role in ("manager", "hr"):
        current["user"] = users[role]
        assert client.get("/api/admin/people", params={"q": "a"}).status_code == 403


def test_account_link_saved_through_the_api_persists_across_reads(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    assert client.patch(f"/api/admin/users/{users['admin'].id}", json={"employee_id": "CEO"}).status_code == 200
    db.expire_all()
    assert db.get(AppUser, users["admin"].id).employee_id == "CEO"
    row = next(r for r in client.get("/api/admin/users").json() if r["id"] == users["admin"].id)
    assert row["employee_id"] == "CEO" and row["role"] == "administrator"
    assert ids(client.get("/api/employees")) == {"CEO", "M", "A", "B", "H", "OTHER", "C"}  # admins still see everyone


def test_new_account_is_saved_and_listed(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    object_id = str(uuid4())
    created = client.post("/api/admin/users", json={"tenant_id": TENANT, "object_id": object_id, "role": "manager", "employee_id": "A"})
    assert created.status_code == 201, created.text
    assert any(r["object_id"] == object_id and r["employee_id"] == "A" for r in client.get("/api/admin/users").json())
    assert db.scalar(select(AccessAudit).where(AccessAudit.action == "invite", AccessAudit.target_id == created.json()["id"]))


def test_hr_grant_can_be_added_changed_and_removed_and_is_enforced(workspace):
    client, db, users, current, app = workspace
    hr = users["hr"]
    grant_path = f"/api/admin/users/{hr.id}/teams"
    current["user"] = users["admin"]
    assert client.put(grant_path, json={"manager_employee_id": "M", "can_calibrate": False}).status_code == 200
    current["user"] = hr
    assert ids(client.get("/api/employees")) == {"A", "B"}          # never their own record (H)
    assert client.patch("/api/employees/A/calibration", json={"calibrated_rating": 2}).status_code == 404
    # Change the same assignment to view-and-calibrate: one grant, updated in place.
    current["user"] = users["admin"]
    assert client.put(grant_path, json={"manager_employee_id": "M", "can_calibrate": True}).status_code == 200
    assert db.scalars(select(TeamGrant).where(TeamGrant.user_id == hr.id)).all()[0].can_calibrate is True
    current["user"] = hr
    assert client.patch("/api/employees/A/calibration", json={"calibrated_rating": 2}).status_code == 200
    # The HR partner acts under their own identity in the audit trail.
    assert db.scalar(select(AccessAudit).where(AccessAudit.action == "calibration_history").order_by(AccessAudit.id.desc())).actor_id == hr.id
    current["user"] = users["admin"]
    assert client.delete(f"{grant_path}/M").status_code == 204
    current["user"] = hr
    assert ids(client.get("/api/employees")) == set()


def test_hr_grant_must_name_a_current_manager_with_reports(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    path = f"/api/admin/users/{users['hr'].id}/teams"
    response = client.put(path, json={"manager_employee_id": "B", "can_calibrate": False})   # B has no reports
    assert response.status_code == 422 and "reports" in response.json()["detail"]
    assert client.put(path, json={"manager_employee_id": "NOPE"}).status_code == 422
    assert db.scalar(select(TeamGrant).where(TeamGrant.user_id == users["hr"].id)) is None


def test_account_list_includes_linked_employee_email_for_search_and_stays_admin_only(workspace):
    client, db, users, current, app = workspace
    db.get(Employee, "M").email = "manager.m@example.invalid"
    db.commit()
    current["user"] = users["admin"]
    rows = client.get("/api/admin/users").json()
    linked = [r for r in rows if r["employee_id"] == "M"]
    assert linked and all(r["employee_email"] == "manager.m@example.invalid" for r in linked)
    # Accounts without an employee record have no email; the field is always present.
    assert all("employee_email" in r for r in rows)
    assert all(r["employee_email"] is None for r in rows if r["employee_id"] is None)
    for role in ("manager", "hr"):
        current["user"] = users[role]
        assert client.get("/api/admin/users").status_code == 403
