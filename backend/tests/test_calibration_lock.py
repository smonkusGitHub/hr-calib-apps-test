"""Administrator-controlled calibration lock. Fictional data only.

Fixture hierarchy (test_access): CEO -> M -> A -> B, M -> H, CEO -> OTHER -> C.
Accounts: manager (M), hr (H), other (OTHER), admin.
"""
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.config import settings
from app.default_access import resolve_account
from app.models import AccessAudit, AppUser, Employee, EmployeeIdentity, TeamGrant
from test_access import TENANT, ids, new_session, workspace  # noqa: F401  (pytest fixture)

LOCKED = "Calibration is locked for your account"


def lock(client, user_id, locked=True):
    return client.put(f"/api/admin/users/{user_id}/calibration-lock", json={"locked": locked})


def writes(client, employee_id, session_id=None):
    """Every server-side calibration mutation: rating and rationale (with reason), eligibility, revert."""
    params = {"session_id": session_id} if session_id else {}
    return [
        client.patch(f"/api/employees/{employee_id}/calibration", params=params, json={"calibrated_rating": 2, "rationale": "Fictional"}),
        client.patch(f"/api/employees/{employee_id}/calibration", params=params, json={"rationale": "Rationale only"}),
        client.put(f"/api/employees/{employee_id}/eligibility", params=params, json={"excluded": True, "reason": "Other"}),
        client.post(f"/api/employees/{employee_id}/revert", params=params),
    ]


def test_a_locked_manager_can_read_but_every_calibration_change_is_refused(workspace):
    client, db, users, current, app = workspace
    manager = users["manager"]
    session_id = new_session(client)
    current["user"] = users["admin"]
    assert lock(client, manager.id).json()["calibration_locked"] is True
    current["user"] = manager
    assert client.get("/api/me").json()["calibration_locked"] is True
    # Reading, filtering and exporting rely on reads, which are unchanged.
    assert ids(client.get("/api/employees")) == {"A", "B", "H"}
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == {"A", "B", "H"}
    assert client.get("/api/employees/A").status_code == 200
    assert all(not e["can_calibrate"] for e in client.get("/api/employees").json())
    # Native team and saved view: every mutation endpoint, including revert, is refused with a clear reason.
    for response in writes(client, "A") + writes(client, "A", session_id):
        assert response.status_code == 403 and LOCKED in response.json()["detail"]
    db.expire_all()
    assert db.get(Employee, "A").rating_overall_calibrated != 2
    # Saved-view settings are view-only and stay available.
    assert client.put(f"/api/sessions/{session_id}/exclusions/B", json={"hidden": True}).status_code == 200


def test_the_lock_overrides_calibration_proxies_and_unlock_restores_them(workspace):
    client, db, users, current, app = workspace
    hr = users["hr"]
    db.add(TeamGrant(user_id=hr.id, manager_employee_id="OTHER", can_calibrate=True))
    db.commit()
    current["user"] = users["admin"]
    assert lock(client, hr.id).status_code == 200
    current["user"] = hr
    assert ids(client.get("/api/employees")) == {"C"}
    for response in writes(client, "C"):
        assert response.status_code == 403
    current["user"] = users["admin"]
    assert lock(client, hr.id, False).json()["calibration_locked"] is False
    current["user"] = hr
    assert client.get("/api/employees/C").json()["can_calibrate"] is True
    assert client.patch("/api/employees/C/calibration", json={"calibrated_rating": 2}).status_code == 200


def test_only_administrators_lock_and_unlock_and_every_change_is_audited(workspace):
    client, db, users, current, app = workspace
    target = users["other"].id
    for role in ("manager", "hr"):
        current["user"] = users[role]
        assert lock(client, target).status_code == 403
    current["user"] = users["admin"]
    assert lock(client, target).status_code == 200
    assert lock(client, target).status_code == 200                       # already locked: no duplicate audit
    assert lock(client, target, False).status_code == 200
    assert lock(client, "no-such-account").status_code == 404
    actions = list(db.scalars(select(AccessAudit.action).where(AccessAudit.target_id == target).order_by(AccessAudit.id)))
    assert actions == ["calibration_lock", "calibration_unlock"]
    audit = db.scalar(select(AccessAudit).where(AccessAudit.action == "calibration_lock"))
    assert audit.actor_id == users["admin"].id and audit.detail == {"role": "manager", "employee_id": "OTHER"}


def test_administrators_cannot_be_locked_and_locked_accounts_cannot_become_administrators(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    assert lock(client, users["admin"].id).status_code == 409
    other = users["other"].id
    assert lock(client, other).status_code == 200
    response = client.patch(f"/api/admin/users/{other}", json={"role": "administrator"})
    assert response.status_code == 409 and "Unlock calibration" in response.json()["detail"]
    assert client.patch(f"/api/admin/users/{other}", json={"role": "hr_partner"}).status_code == 200   # other roles keep the lock
    db.expire_all()
    assert db.get(AppUser, other).calibration_locked is True


def test_the_lock_survives_sign_in_identity_imports_deactivation_and_default_access(workspace, monkeypatch):
    client, db, users, current, app = workspace
    other = users["other"]
    db.add(EmployeeIdentity(employee_id="OTHER", tenant_id=TENANT, object_id=other.object_id, updated_by="admin"))
    db.commit()
    current["user"] = users["admin"]
    assert lock(client, other.id).status_code == 200
    # Sign-in resolves the same account record, lock intact.
    assert resolve_account(db, TENANT, other.object_id).calibration_locked is True
    # Re-importing identity mappings never touches accounts.
    csv = f"Employee ID,Entra Object ID\nOTHER,{other.object_id}\n"
    preview = client.post("/api/admin/identity-mappings/preview", json={"csv": csv})
    assert preview.status_code == 200, preview.text
    assert client.post("/api/admin/identity-mappings/commit", json={"csv": csv, "sha256": preview.json()["sha256"]}).status_code == 200
    db.expire_all()
    assert db.get(AppUser, other.id).calibration_locked is True
    # Deactivation is separate: reactivating keeps the lock.
    assert client.patch(f"/api/admin/users/{other.id}", json={"active": False}).status_code == 200
    assert client.patch(f"/api/admin/users/{other.id}", json={"active": True}).status_code == 200
    db.expire_all()
    assert db.get(AppUser, other.id).calibration_locked is True
    # A default-access account keeps its lock across sign-ins while it stays valid.
    monkeypatch.setattr(settings, "default_manager_access", True)
    object_id = str(uuid4())
    db.add(EmployeeIdentity(employee_id="A", tenant_id=TENANT, object_id=object_id, updated_by="admin"))
    db.commit()
    default = resolve_account(db, TENANT, object_id)
    assert default is not None and default.role == "manager"
    assert lock(client, default.id).status_code == 200
    again = resolve_account(db, TENANT, object_id)
    assert again.id == default.id and again.calibration_locked is True
    current["user"] = again
    assert ids(client.get("/api/employees")) == {"B"}
    assert client.patch("/api/employees/B/calibration", json={"calibrated_rating": 3}).status_code == 403


@pytest.mark.parametrize("role", ["manager", "hr"])
def test_locked_accounts_keep_team_visibility_and_access_revision_changes(workspace, role):
    client, db, users, current, app = workspace
    user = users[role]
    if role == "hr":
        db.add(TeamGrant(user_id=user.id, manager_employee_id="M", can_calibrate=True))
        db.commit()
    current["user"] = user
    before_ids = ids(client.get("/api/employees"))
    before = client.get("/api/sessions").headers["X-Access-Revision"]
    current["user"] = users["admin"]
    assert lock(client, user.id).status_code == 200
    current["user"] = user
    assert ids(client.get("/api/employees")) == before_ids                # visibility unchanged
    assert client.get("/api/sessions").headers["X-Access-Revision"] != before   # open sessions reload promptly
