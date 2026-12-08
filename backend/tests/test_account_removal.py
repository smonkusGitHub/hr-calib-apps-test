"""Removing deactivated account records from Configure -> Access. Fictional data only.

Fixture hierarchy (test_access): CEO -> M -> A -> B, M -> H, CEO -> OTHER -> C.
Accounts: manager (M), hr (H), other (OTHER), admin.
"""
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.config import settings
from app.default_access import resolve_account
from app.models import AccessAudit, AppUser, CalibrationEvent, CalibrationSession, EmployeeIdentity, SessionMember, TeamGrant
from test_access import TENANT, new_session, workspace  # noqa: F401  (pytest fixture)


def remove(client, user_id, confirmation="REMOVE"):
    return client.post(f"/api/admin/users/{user_id}/remove", json={"confirmation": confirmation})


def deactivate(client, user_id):
    assert client.patch(f"/api/admin/users/{user_id}", json={"active": False}).status_code == 200


def row(client, user_id):
    return next((r for r in client.get("/api/admin/users").json() if r["id"] == user_id), None)


def test_only_administrators_can_remove_accounts(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["manager"]
    assert remove(client, users["other"].id).status_code == 403
    current["user"] = users["hr"]
    assert remove(client, users["other"].id).status_code == 403
    assert db.get(AppUser, users["other"].id) is not None


def test_removal_is_refused_for_active_own_unknown_or_unconfirmed_accounts(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    other = users["other"].id
    assert remove(client, other).status_code == 409                      # still active: deactivate first
    deactivate(client, other)
    assert remove(client, other, "remove").status_code == 422            # exact typed confirmation
    assert remove(client, other, "").status_code == 422
    assert remove(client, users["admin"].id).status_code == 409          # never your own account
    assert remove(client, "no-such-account").status_code == 404
    assert db.get(AppUser, other) is not None


def test_removing_a_deactivated_account_keeps_history_mappings_and_audits_the_action(workspace):
    client, db, users, current, app = workspace
    hr = users["hr"]
    db.add(EmployeeIdentity(employee_id="H", tenant_id=TENANT, object_id=hr.object_id, updated_by="admin"))
    db.commit()
    # The HR partner acted in a shared saved view before leaving.
    session_id = new_session(client)
    assert client.put(f"/api/sessions/{session_id}/members", json={"user_id": hr.id, "can_manage": True}).status_code == 200
    current["user"] = users["admin"]
    assert client.put(f"/api/admin/users/{hr.id}/teams", json={"manager_employee_id": "M", "can_calibrate": True}).status_code == 200
    current["user"] = hr
    assert client.patch("/api/employees/A/calibration", json={"calibrated_rating": 4, "rationale": "Fictional rationale"}).status_code == 200
    current["user"] = users["admin"]
    deactivate(client, hr.id)
    response = remove(client, hr.id)
    assert response.status_code == 200, response.text
    assert response.json() == {"id": hr.id, "regains_default_access": False}   # switch off by default
    db.expire_all()
    assert db.get(AppUser, hr.id) is None
    assert row(client, hr.id) is None
    assert db.scalar(select(SessionMember).where(SessionMember.user_id == hr.id)) is None
    assert db.scalar(select(TeamGrant).where(TeamGrant.user_id == hr.id)) is None
    # Calibration history and its recorded actor name stay; the identity mapping stays for reuse.
    event = db.scalar(select(CalibrationEvent).where(CalibrationEvent.actor_id == hr.id))
    assert event is not None
    from app.calibration_history import history_payload
    from app.models import Employee
    entries = [e for d in history_payload(db, "A", event.cycle_id)["decisions"] for e in d["entries"]]
    names = {e["actor_name"] for e in entries if e["actor_id"] == hr.id}
    assert names == {db.get(Employee, "H").employee_name}                # recorded name, not "Earlier account"
    assert db.scalar(select(EmployeeIdentity).where(EmployeeIdentity.object_id == hr.object_id)) is not None
    audit = db.scalar(select(AccessAudit).where(AccessAudit.action == "remove_account", AccessAudit.target_id == hr.id))
    assert audit.actor_id == users["admin"].id
    assert audit.detail["role"] == "hr_partner" and audit.detail["session_memberships_removed"] == 1
    # With the switch off, the removed identity has no route back in.
    assert resolve_account(db, TENANT, hr.object_id) is None


def test_active_saved_views_block_removal_and_archived_ones_move_to_the_administrator(workspace):
    client, db, users, current, app = workspace
    manager = users["manager"]
    active_view = new_session(client)
    archived_view = client.post("/api/sessions", json={"name": "Earlier calibration", "manager_employee_id": "M"}).json()["id"]
    assert client.delete(f"/api/sessions/{archived_view}").status_code == 204
    current["user"] = users["admin"]
    deactivate(client, manager.id)
    response = remove(client, manager.id)
    assert response.status_code == 409 and "Archive" in response.json()["detail"]
    db.get(CalibrationSession, active_view).active = False
    db.commit()
    assert remove(client, manager.id).status_code == 200
    db.expire_all()
    assert {db.get(CalibrationSession, v).owner_id for v in (active_view, archived_view)} == {users["admin"].id}
    audit = db.scalar(select(AccessAudit).where(AccessAudit.action == "remove_account", AccessAudit.target_id == manager.id))
    assert audit.detail["archived_views_reassigned"] == 2


def test_removed_mapped_current_employee_regains_default_access_when_enabled(workspace, monkeypatch):
    """Agreed behaviour: removal is allowed; the administrator is warned the person gets back in."""
    client, db, users, current, app = workspace
    monkeypatch.setattr(settings, "default_manager_access", True)
    other = users["other"]
    db.add(EmployeeIdentity(employee_id="OTHER", tenant_id=TENANT, object_id=other.object_id, updated_by="admin"))
    db.commit()
    current["user"] = users["admin"]
    deactivate(client, other.id)
    assert resolve_account(db, TENANT, other.object_id) is None          # deactivated: stays revoked
    assert row(client, other.id)["regains_default_access_if_removed"] is True
    response = remove(client, other.id)
    assert response.status_code == 200 and response.json()["regains_default_access"] is True
    renewed = resolve_account(db, TENANT, other.object_id)
    assert renewed is not None and renewed.id != other.id
    assert renewed.role == "manager" and renewed.employee_id == "OTHER"   # default scope only, not the old role


@pytest.mark.parametrize("case", ["switch_off", "unmapped", "not_current", "other_active_account"])
def test_warning_is_only_shown_when_the_person_would_really_get_back_in(workspace, monkeypatch, case):
    client, db, users, current, app = workspace
    monkeypatch.setattr(settings, "default_manager_access", case != "switch_off")
    other = users["other"]
    if case != "unmapped":
        db.add(EmployeeIdentity(employee_id="OTHER", tenant_id=TENANT, object_id=other.object_id, updated_by="admin"))
    db.commit()
    current["user"] = users["admin"]
    deactivate(client, other.id)
    if case == "not_current":
        from app.models import Employee
        db.get(Employee, "OTHER").active = False
        db.commit()
    if case == "other_active_account":
        db.add(AppUser(id=str(uuid4()), tenant_id=TENANT, object_id=str(uuid4()), employee_id="OTHER", role="manager", active=True))
        db.commit()
    assert row(client, other.id)["regains_default_access_if_removed"] is False
    assert remove(client, other.id).json()["regains_default_access"] is False
    assert row(client, users["manager"].id)["regains_default_access_if_removed"] is False   # active rows never warn
