"""Automatic default manager access (DEFAULT_MANAGER_ACCESS) and proxy grants. Fictional data only.

Fixture hierarchy (test_access): CEO -> M -> A -> B, M -> H, CEO -> OTHER -> C.
"""
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.accounts import DEFAULT_ACCESS_MARK, account_rows
from app.auth import require_user
from app.config import settings
from app.default_access import resolve_account
from app.models import AccessAudit, AppUser, CalibrationEvent, Employee, EmployeeIdentity, TeamGrant
from test_access import TENANT, ids, workspace  # noqa: F401  (pytest fixture)


def _map(db, employee_id):
    object_id = str(uuid4())
    db.add(EmployeeIdentity(employee_id=employee_id, tenant_id=TENANT, object_id=object_id, updated_by="admin"))
    db.commit()
    return object_id


@pytest.fixture
def switch(monkeypatch):
    monkeypatch.setattr(settings, "default_manager_access", True)


def test_switch_off_by_default_keeps_invitation_only_access(workspace):
    client, db, users, current, app = workspace
    assert settings.default_manager_access is False
    assert resolve_account(db, TENANT, _map(db, "A")) is None
    assert db.scalar(select(AppUser).where(AppUser.employee_id == "A")) is None


def test_mapped_current_employee_gets_a_default_manager_account_for_their_descendants(workspace, switch):
    client, db, users, current, app = workspace
    user = resolve_account(db, TENANT, _map(db, "A"))
    assert user is not None and user.role == "manager" and user.employee_id == "A"
    assert user.invited_by == DEFAULT_ACCESS_MARK
    assert db.scalar(select(AccessAudit).where(AccessAudit.action == "default_access", AccessAudit.target_id == user.id))
    current["user"] = user
    assert ids(client.get("/api/employees")) == {"B"}            # descendants only, never their own record
    # Signing in again reuses the same account.
    assert resolve_account(db, TENANT, user.object_id).id == user.id


def test_unmapped_and_inactive_identities_get_no_employee_data(workspace, switch):
    client, db, users, current, app = workspace
    assert resolve_account(db, TENANT, str(uuid4())) is None      # no imported identity
    object_id = _map(db, "C")
    db.get(Employee, "C").active = False
    db.commit()
    assert resolve_account(db, TENANT, object_id) is None          # identity maps to a former employee


def test_revoked_accounts_are_never_reactivated(workspace, switch):
    client, db, users, current, app = workspace
    object_id = _map(db, "A")
    user = resolve_account(db, TENANT, object_id)
    current["user"] = users["admin"]
    assert client.patch(f"/api/admin/users/{user.id}", json={"active": False}).status_code == 200
    assert resolve_account(db, TENANT, object_id) is None
    db.expire_all()
    assert db.get(AppUser, user.id).active is False


def test_explicit_roles_and_accounts_are_preserved(workspace, switch):
    client, db, users, current, app = workspace
    hr = users["hr"]
    db.add(EmployeeIdentity(employee_id="H", tenant_id=TENANT, object_id=hr.object_id, updated_by="admin"))
    db.commit()
    resolved = resolve_account(db, TENANT, hr.object_id)
    assert resolved.id == hr.id and resolved.role == "hr_partner"      # not turned into a default manager
    # An employee already represented by an explicit account gets no second, default account.
    assert resolve_account(db, TENANT, _map(db, "M")) is None


def test_default_accounts_lose_access_when_the_switch_mapping_or_employment_changes(workspace, switch, monkeypatch):
    client, db, users, current, app = workspace
    object_id = _map(db, "A")
    assert resolve_account(db, TENANT, object_id) is not None
    monkeypatch.setattr(settings, "default_manager_access", False)
    assert resolve_account(db, TENANT, object_id) is None
    monkeypatch.setattr(settings, "default_manager_access", True)
    db.delete(db.get(EmployeeIdentity, "A"))
    db.commit()
    assert resolve_account(db, TENANT, object_id) is None


def test_an_administrator_edit_makes_a_default_account_explicit(workspace, switch, monkeypatch):
    client, db, users, current, app = workspace
    object_id = _map(db, "A")
    user = resolve_account(db, TENANT, object_id)
    current["user"] = users["admin"]
    assert client.patch(f"/api/admin/users/{user.id}", json={"role": "hr_partner"}).status_code == 200
    db.expire_all()
    assert db.get(AppUser, user.id).invited_by == users["admin"].id
    monkeypatch.setattr(settings, "default_manager_access", False)
    assert resolve_account(db, TENANT, object_id).role == "hr_partner"


def test_sign_in_path_provisions_through_require_user(workspace, switch, monkeypatch):
    client, db, users, current, app = workspace
    object_id = _map(db, "A")
    app.dependency_overrides.pop(require_user)
    monkeypatch.setattr("app.auth.verify_access_token", lambda token: {"tid": TENANT, "oid": object_id})
    response = client.get("/api/employees", headers={"Authorization": "Bearer fictional"})
    assert response.status_code == 200 and {e["employee_id"] for e in response.json()} == {"B"}
    monkeypatch.setattr("app.auth.verify_access_token", lambda token: {"tid": TENANT, "oid": str(uuid4())})
    assert client.get("/api/employees", headers={"Authorization": "Bearer fictional"}).status_code == 403


def test_managers_can_hold_proxy_teams_with_view_or_calibrate_permission(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    manager = users["manager"]                                         # M: sees A, B, H
    assert client.put(f"/api/admin/users/{manager.id}/teams", json={"manager_employee_id": "OTHER", "can_calibrate": False}).status_code == 200
    current["user"] = manager
    assert ids(client.get("/api/employees")) == {"A", "B", "H", "C"}
    # View-only proxy: the proxied team cannot be calibrated.
    assert client.patch("/api/employees/C/calibration", json={"calibrated_rating": 2}).status_code in {403, 404}
    current["user"] = users["admin"]
    assert client.put(f"/api/admin/users/{manager.id}/teams", json={"manager_employee_id": "OTHER", "can_calibrate": True}).status_code == 200
    current["user"] = manager
    assert client.patch("/api/employees/C/calibration", json={"calibrated_rating": 2}).status_code == 200
    # The change is attributed to the signed-in manager, never to the proxied manager.
    event = db.scalar(select(CalibrationEvent).where(CalibrationEvent.employee_id == "C").order_by(CalibrationEvent.id.desc()))
    assert event.actor_id == manager.id


def test_access_counts_distinct_records_even_when_proxy_teams_overlap(workspace):
    client, db, users, current, app = workspace
    hr = users["hr"]
    db.add_all([TeamGrant(user_id=hr.id, manager_employee_id="M", can_calibrate=False),
                TeamGrant(user_id=hr.id, manager_employee_id="A", can_calibrate=False)])   # A's team is inside M's
    db.commit()
    row = next(r for r in account_rows(db, users["admin"]) if r["id"] == hr.id)
    assert row["proxy_count"] == 2
    assert row["scope"]["employee_count"] == 2       # A and B once each; H's own record is never counted
    current["user"] = hr
    assert ids(client.get("/api/employees")) == {"A", "B"}


def test_proxy_grants_need_a_manager_or_hr_partner_account(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    admin_id = users["admin"].id
    assert client.put(f"/api/admin/users/{admin_id}/teams", json={"manager_employee_id": "M"}).status_code == 422
    for role in ("manager", "hr"):
        current["user"] = users[role]
        assert client.put(f"/api/admin/users/{users['other'].id}/teams", json={"manager_employee_id": "M"}).status_code == 403


def test_hierarchy_ids_stay_within_the_authorised_scope(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["manager"]                     # M: sees A, B, H; M's own record is withheld
    rows = {e["employee_id"]: e for e in client.get("/api/employees").json()}
    assert "M" not in rows
    # Direct manager IDs let the screen group under M without M ever appearing in ancestry lists.
    assert rows["A"]["manager_employee_id"] == "M" and rows["B"]["manager_employee_id"] == "A"
    assert rows["B"]["ancestor_ids"] == ["A"] and rows["A"]["ancestor_ids"] == []
    assert all(set(e["ancestor_ids"]) <= set(rows) for e in rows.values())
