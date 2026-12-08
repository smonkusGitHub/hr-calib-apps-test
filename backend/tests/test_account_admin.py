"""Production account management, scope explanations and direct-request boundaries.

Fixture hierarchy (fictional): CEO -> M -> A -> B, M -> H, CEO -> OTHER -> C.
Accounts: manager(M), hr(H, hr_partner), other(OTHER, manager), admin(no mapping).
"""
from uuid import uuid4

from sqlalchemy import select

from app.models import AccessAudit, AppUser, Employee, TeamGrant
from test_access import ids, workspace  # noqa: F401  (pytest fixture)

ADMIN_ONLY = [
    ("get", "/api/admin/users", None),
    ("patch", "/api/admin/users/{hr}", {"active": False}),
    ("get", "/api/admin/people", None),
    ("get", "/api/admin/activity", None),
    ("put", "/api/admin/users/{hr}/teams", {"manager_employee_id": "M"}),
    ("delete", "/api/admin/users/{hr}/teams/M", None),
    ("delete", "/api/admin/users/{hr}", None),
    ("put", "/api/settings/theme", {"revision": 0, "colors": {}}),
]


def call(client, method, path, body):
    return getattr(client, method)(path, json=body) if body is not None else getattr(client, method)(path)


def test_account_management_and_activity_are_enforced_on_the_server(workspace):
    client, db, users, current, app = workspace
    for role in ("manager", "hr"):
        current["user"] = users[role]
        for method, path, body in ADMIN_ONLY:
            response = call(client, method, path.format(hr=users["hr"].id), body)
            assert response.status_code == 403, (role, method, path, response.status_code)
    # Nothing changed by the refused requests.
    assert db.get(AppUser, users["hr"].id).active is True


def test_admin_lists_accounts_with_mappings_grants_and_scope_without_assessment_data(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    assert client.put(f"/api/admin/users/{users['hr'].id}/teams", json={"manager_employee_id": "A", "can_calibrate": False}).status_code == 200
    rows = {row["id"]: row for row in client.get("/api/admin/users").json()}
    hr = rows[users["hr"].id]
    assert hr["role"] == "hr_partner" and hr["employee_id"] == "H" and hr["employee_current"] is True
    assert hr["grants"] == [{"manager_employee_id": "A", "manager_name": db.get(Employee, "A").employee_name,
                             "manager_current": True, "can_calibrate": False}]
    assert hr["scope"] == {"status": "ok", "employee_count": 1}
    assert rows[users["admin"].id]["is_self"] is True
    forbidden = {"rating_overall_current", "rating_overall_calibrated", "rationale", "objectives", "age", "gender"}
    assert not forbidden & set(hr)


def test_patch_changes_mapping_and_role_with_audit_and_validation(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    target = users["other"].id
    # Unknown or already-mapped employees are refused.
    assert client.patch(f"/api/admin/users/{target}", json={"employee_id": "NOPE"}).status_code == 422
    assert client.patch(f"/api/admin/users/{target}", json={"employee_id": "M"}).status_code == 409
    # Managers and HR partners always need a mapping.
    assert client.patch(f"/api/admin/users/{target}", json={"employee_id": None}).status_code == 422
    changed = client.patch(f"/api/admin/users/{target}", json={"employee_id": "C"})
    assert changed.status_code == 200, changed.text
    assert changed.json()["employee_id"] == "C"
    assert changed.json()["scope"] == {"status": "no_reports", "employee_count": 0}
    promoted = client.patch(f"/api/admin/users/{target}", json={"role": "hr_partner"})
    assert promoted.status_code == 200 and promoted.json()["scope"]["status"] == "no_team_grants"
    entry = db.scalars(select(AccessAudit).where(AccessAudit.action == "update_account")).all()[-1]
    assert entry.actor_id == users["admin"].id and entry.detail["changed"]["role"] == {"previous": "manager", "new": "hr_partner"}


def test_admin_cannot_demote_or_deactivate_themselves(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    me = users["admin"].id
    assert client.patch(f"/api/admin/users/{me}", json={"role": "manager", "employee_id": "M"}).status_code == 409
    assert client.patch(f"/api/admin/users/{me}", json={"active": False}).status_code == 409
    assert client.delete(f"/api/admin/users/{me}").status_code == 409
    assert db.get(AppUser, me).role == "administrator" and db.get(AppUser, me).active is True


def test_deactivation_removes_grants_so_reactivation_does_not_restore_team_scope(workspace):
    client, db, users, current, app = workspace
    hr = users["hr"]
    current["user"] = users["admin"]
    assert client.put(f"/api/admin/users/{hr.id}/teams", json={"manager_employee_id": "M"}).status_code == 200
    current["user"] = hr
    assert ids(client.get("/api/employees")) == {"A", "B"}  # own record H excluded
    current["user"] = users["admin"]
    assert client.patch(f"/api/admin/users/{hr.id}", json={"active": False}).status_code == 200
    assert db.scalar(select(TeamGrant).where(TeamGrant.user_id == hr.id)) is None
    current["user"] = db.get(AppUser, hr.id)
    # Revoked: every read and write is refused, not merely hidden in the browser.
    assert client.get("/api/employees").status_code == 403
    assert client.get("/api/employees/A").status_code == 403
    assert client.patch("/api/employees/A/calibration", json={"calibrated_rating": 5}).status_code == 403
    current["user"] = users["admin"]
    reactivated = client.patch(f"/api/admin/users/{hr.id}", json={"active": True})
    assert reactivated.status_code == 200 and reactivated.json()["grants"] == []
    assert reactivated.json()["scope"]["status"] == "no_team_grants"
    current["user"] = db.get(AppUser, hr.id)
    assert ids(client.get("/api/employees")) == set()


def test_revoke_endpoint_also_removes_grants(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    hr = users["hr"].id
    assert client.put(f"/api/admin/users/{hr}/teams", json={"manager_employee_id": "M"}).status_code == 200
    assert client.delete(f"/api/admin/users/{hr}").status_code == 204
    assert db.get(AppUser, hr).active is False
    assert db.scalar(select(TeamGrant).where(TeamGrant.user_id == hr)) is None


def test_proxy_grants_follow_the_account_role(workspace):
    """Managers and HR partners can hold proxy grants; a change to administrator removes them."""
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    hr = users["hr"].id
    assert client.put(f"/api/admin/users/{hr}/teams", json={"manager_employee_id": "OTHER"}).status_code == 200
    # HR partner -> manager keeps the explicitly assigned proxy team.
    assert client.patch(f"/api/admin/users/{hr}", json={"role": "manager"}).status_code == 200
    assert db.scalar(select(TeamGrant).where(TeamGrant.user_id == hr)) is not None
    current["user"] = db.get(AppUser, hr)
    assert ids(client.get("/api/employees")) == {"C"}  # OTHER's team via the proxy; H has no reports of their own
    # Manager -> administrator drops proxies, so a later role change never silently restores them.
    current["user"] = users["admin"]
    assert client.patch(f"/api/admin/users/{hr}", json={"role": "administrator"}).status_code == 200
    assert db.scalar(select(TeamGrant).where(TeamGrant.user_id == hr)) is None
    assert client.patch(f"/api/admin/users/{hr}", json={"role": "manager"}).status_code == 200
    current["user"] = db.get(AppUser, hr)
    assert ids(client.get("/api/employees")) == set()


def test_me_explains_missing_mapping_or_grants_without_broadening_access(workspace):
    client, db, users, current, app = workspace
    unmapped = AppUser(id=str(uuid4()), tenant_id=users["admin"].tenant_id, object_id=str(uuid4()),
                       employee_id=None, role="manager", active=True)
    db.add(unmapped)
    db.commit()
    for user, status, count in [(unmapped, "no_employee_mapping", 0), (users["hr"], "no_team_grants", 0),
                                (users["manager"], "ok", 3), (users["admin"], "ok", 7)]:
        current["user"] = user
        response = client.get("/api/me")
        assert response.status_code == 200
        assert response.json()["scope"] == {"status": status, "employee_count": count}, user.role
        assert len(ids(client.get("/api/employees"))) == count


def test_mapped_employee_who_left_gets_an_explanation_not_access(workspace):
    client, db, users, current, app = workspace
    db.get(Employee, "M").active = False
    db.commit()
    current["user"] = users["manager"]
    assert client.get("/api/me").json()["scope"]["status"] == "mapped_employee_not_current"


def test_direct_requests_cannot_reach_out_of_scope_details_history_or_metrics(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["manager"]
    for path in ["/api/employees/C", "/api/employees/C/calibration-history", "/api/employees/M"]:
        assert client.get(path).status_code == 404, path
    assert client.patch("/api/employees/C/calibration", json={"calibrated_rating": 1}).status_code == 404
    assert client.post("/api/employees/C/revert").status_code == 404
    assert client.put("/api/employees/C/eligibility", json={"excluded": True}).status_code == 404
    assert client.post("/api/sessions", json={"name": "x", "manager_employee_id": "OTHER"}).status_code == 403
    # Attributable metrics count only the manager's own scope (A, B, H), not the organisation.
    assert client.get("/api/metrics/movement").json()["total"] == 3
    current["user"] = users["admin"]
    assert client.get("/api/metrics/movement").json()["total"] == 7


def test_administrator_sees_every_current_employee_but_not_former_ones(workspace):
    client, db, users, current, app = workspace
    db.get(Employee, "C").active = False
    db.commit()
    current["user"] = users["admin"]
    assert ids(client.get("/api/employees")) == {"CEO", "M", "A", "B", "H", "OTHER"}
    assert client.get("/api/employees/C").status_code == 404


def test_people_search_returns_current_employees_only(workspace):
    client, db, users, current, app = workspace
    db.get(Employee, "C").active = False
    db.commit()
    current["user"] = users["admin"]
    found = {row["employee_id"]: row for row in client.get("/api/admin/people").json()["people"]}
    assert "C" not in found and found["M"]["has_reports"] is True and found["B"]["has_reports"] is False


def test_activity_feed_lists_access_changes_for_administrators(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    assert client.patch(f"/api/admin/users/{users['other'].id}", json={"employee_id": "C"}).status_code == 200
    entries = client.get("/api/admin/activity").json()
    # main's activity feed labels an unlinked account by role plus a short id.
    assert any(entry["action"] == "update_account" and entry["actor"].startswith("Administrator")
               and entry["actor_id"] == users["admin"].id for entry in entries)
