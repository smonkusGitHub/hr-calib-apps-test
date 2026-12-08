"""Configure -> Lock access: eligible population, search, individual/bulk/Lock all, and pre-sign-in locks.

Fixture hierarchy (test_access): CEO -> M -> A -> B, M -> H, CEO -> OTHER -> C.
Accounts: manager (M), hr (H), other (OTHER), admin (no employee). Fictional data only.
Eligible population: managers with current reports (CEO, M, A, OTHER) plus manager/HR accounts (H).
"""
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.accounts import DEFAULT_ACCESS_MARK
from app.calibration_locks import ADMINISTRATOR, NO_MAPPING
from app.config import settings
from app.default_access import resolve_account
from app.models import AccessAudit, AppUser, Employee, EmployeeIdentity
from test_access import TENANT, ids, new_session, workspace  # noqa: F401  (pytest fixture)
from test_calibration_lock import LOCKED, writes

URL = "/api/admin/calibration-locks"


@pytest.fixture
def admin(workspace, monkeypatch):
    monkeypatch.setattr(settings, "default_manager_access", True)
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    return workspace


def _map(db, employee_id):
    object_id = str(uuid4())
    db.add(EmployeeIdentity(employee_id=employee_id, tenant_id=TENANT, object_id=object_id, updated_by="admin"))
    db.commit()
    return object_id


def listing(client, **params):
    response = client.get(URL, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def account_count(db):
    return db.scalar(select(func.count()).select_from(AppUser))


def test_population_lists_eligible_people_without_creating_or_locking_accounts(admin):
    client, db, users, current, app = admin
    _map(db, "A")
    before = account_count(db)
    data = listing(client)
    rows = {r["employee_id"]: r for r in data["rows"]}
    assert set(rows) == {"CEO", "M", "A", "OTHER", "H"}
    assert data["total"] == 5 and data["summary"] == {"eligible": 5, "lockable": 4, "locked": 0, "managers_to_lock": 3,
                                                       "managers_locked": 0, "not_managers": 1, "ineligible": 1}
    # Nobody is locked by default.
    assert not any(r["calibration_locked"] for r in rows.values())
    # A mapped manager who has never signed in is listed and lockable.
    assert rows["A"]["lockable"] and rows["A"]["mapped"] and rows["A"]["account_id"] is None
    # A missing mapping is explained, with no control.
    assert not rows["CEO"]["lockable"] and rows["CEO"]["reason"] == NO_MAPPING
    assert rows["H"]["account_role"] == "hr_partner" and rows["H"]["lockable"]
    assert account_count(db) == before      # listing never creates accounts


def test_search_and_pagination_cover_the_complete_population(admin):
    client, db, users, current, app = admin
    pages = [listing(client, limit=2, offset=offset)["rows"] for offset in (0, 2, 4)]
    assert [len(p) for p in pages] == [2, 2, 1]
    assert len({r["employee_id"] for p in pages for r in p}) == 5
    assert [r["employee_id"] for r in listing(client, q="other")["rows"]] == ["OTHER"]   # by employee ID
    name = db.get(Employee, "A").employee_name
    assert "A" in {r["employee_id"] for r in listing(client, q=name.split()[0].lower())["rows"]}   # by name


def test_only_administrators_can_use_lock_access(admin):
    client, db, users, current, app = admin
    for key in ("manager", "hr"):
        current["user"] = users[key]
        assert client.get(URL).status_code == 403
        assert client.put(f"{URL}/A", json={"locked": True}).status_code == 403
        assert client.post(f"{URL}/bulk", json={"employee_ids": ["A"], "locked": True}).status_code == 403
        assert client.post(f"{URL}/lock-all", json={"expected_to_lock": 0}).status_code == 403


def test_locking_before_first_sign_in_prepares_a_locked_default_account_that_sign_in_uses(admin):
    client, db, users, current, app = admin
    object_id = _map(db, "A")
    result = client.put(f"{URL}/A", json={"locked": True})
    assert result.status_code == 200, result.text
    assert result.json()["status"] == "locked" and result.json()["row"]["calibration_locked"]
    prepared = db.scalar(select(AppUser).where(AppUser.employee_id == "A"))
    assert prepared.role == "manager" and prepared.active and prepared.calibration_locked
    assert prepared.invited_by == DEFAULT_ACCESS_MARK and prepared.object_id == object_id
    audit = db.scalar(select(AccessAudit).where(AccessAudit.action == "calibration_lock", AccessAudit.target_id == prepared.id))
    assert audit.detail["before_first_sign_in"] is True and audit.actor_id == users["admin"].id
    # First sign-in uses that account: locked, still able to read.
    signed_in = resolve_account(db, TENANT, object_id)
    assert signed_in.id == prepared.id and signed_in.calibration_locked
    current["user"] = signed_in
    assert ids(client.get("/api/employees")) == {"B"}
    assert all(r.status_code == 403 and LOCKED in r.text for r in writes(client, "B"))
    # Unlocking keeps the normal account and restores calibration.
    current["user"] = users["admin"]
    assert client.put(f"{URL}/A", json={"locked": False}).json()["status"] == "unlocked"
    db.expire_all()
    assert db.get(AppUser, prepared.id).calibration_locked is False
    current["user"] = db.get(AppUser, prepared.id)
    assert client.patch("/api/employees/B/calibration", json={"calibrated_rating": 2}).status_code == 200


def test_prepared_account_still_follows_default_access_rules(admin, monkeypatch):
    client, db, users, current, app = admin
    object_id = _map(db, "A")
    assert client.put(f"{URL}/A", json={"locked": True}).status_code == 200
    monkeypatch.setattr(settings, "default_manager_access", False)
    assert resolve_account(db, TENANT, object_id) is None      # preparing a lock never grants access


def test_automatic_provisioning_and_new_managers_start_unlocked(admin):
    client, db, users, current, app = admin
    _map(db, "A")
    summary = listing(client)["summary"]
    assert client.post(f"{URL}/lock-all", json={"expected_to_lock": summary["managers_to_lock"]}).status_code == 200
    # Lock all is an action on the current population, not a default: a later manager starts unlocked.
    object_id = _map(db, "B")
    db.add(Employee(**{c.name: getattr(db.get(Employee, "C"), c.name) for c in Employee.__table__.columns
                       if c.name not in {"employee_id", "manager_employee_id"}}, employee_id="NEW", manager_employee_id="B"))
    db.commit()
    rows = {r["employee_id"]: r for r in listing(client)["rows"]}
    assert rows["B"]["lockable"] and not rows["B"]["calibration_locked"]
    user = resolve_account(db, TENANT, object_id)
    assert user is not None and user.calibration_locked is False


def test_missing_mapping_and_administrators_are_refused_with_explanations(admin):
    client, db, users, current, app = admin
    before = account_count(db)
    response = client.put(f"{URL}/CEO", json={"locked": True})
    assert response.status_code == 409 and response.json()["detail"] == NO_MAPPING
    assert account_count(db) == before
    users["admin"].employee_id = "CEO"
    db.commit()
    row = next(r for r in listing(client)["rows"] if r["employee_id"] == "CEO")
    assert row["account_role"] == "administrator" and row["reason"] == ADMINISTRATOR and not row["lockable"]
    assert client.put(f"{URL}/CEO", json={"locked": True}).status_code == 409
    assert client.put(f"{URL}/NOT-ELIGIBLE", json={"locked": True}).status_code == 404


def test_bulk_lock_reports_actual_outcomes_and_persists(admin):
    client, db, users, current, app = admin
    _map(db, "A")
    response = client.post(f"{URL}/bulk", json={"employee_ids": ["M", "A", "CEO", "NOPE", "M"], "locked": True})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["counts"] == {"locked": 2, "unlocked": 0, "unchanged": 0, "failed": 2}
    outcome = {r["employee_id"]: r for r in body["results"]}
    assert outcome["CEO"]["reason"] == NO_MAPPING and outcome["NOPE"]["status"] == "failed"
    rows = {r["employee_id"]: r for r in listing(client)["rows"]}
    assert rows["M"]["calibration_locked"] and rows["A"]["calibration_locked"]
    assert client.post(f"{URL}/bulk", json={"employee_ids": ["M"], "locked": True}).json()["counts"]["unchanged"] == 1
    assert client.post(f"{URL}/bulk", json={"employee_ids": ["M", "A"], "locked": False}).json()["counts"]["unlocked"] == 2
    assert not any(r["calibration_locked"] for r in listing(client)["rows"])


def test_lock_all_managers_covers_every_page_and_refuses_a_stale_count(admin):
    client, db, users, current, app = admin
    _map(db, "A")
    summary = listing(client, limit=1)["summary"]
    assert summary["managers_to_lock"] == 3                       # M, OTHER and mapped A; not HR partner H
    stale = client.post(f"{URL}/lock-all", json={"expected_to_lock": 4})
    assert stale.status_code == 409 and "3 would now be locked" in stale.json()["detail"]
    assert listing(client)["summary"]["locked"] == 0
    done = client.post(f"{URL}/lock-all", json={"expected_to_lock": 3}).json()
    assert done["counts"]["locked"] == 3 and done["skipped_ineligible"] == 1 and done["skipped_not_managers"] == 1
    rows = {r["employee_id"]: r for r in listing(client, limit=200)["rows"]}
    assert {k for k, r in rows.items() if r["calibration_locked"]} == {"M", "A", "OTHER"}
    assert not rows["CEO"]["calibration_locked"]


@pytest.mark.parametrize("hr_locked", [False, True])
def test_lock_all_managers_leaves_hr_partner_accounts_unchanged(admin, hr_locked):
    client, db, users, current, app = admin
    hr = users["hr"]
    if hr_locked:   # HR partners can still be locked individually under the existing policy
        assert client.put(f"{URL}/H", json={"locked": True}).json()["status"] == "locked"
    audits = lambda: db.scalars(select(AccessAudit).where(AccessAudit.target_id == hr.id)).all()
    before = len(audits())
    summary = listing(client)["summary"]
    assert summary["not_managers"] == 1
    done = client.post(f"{URL}/lock-all", json={"expected_to_lock": summary["managers_to_lock"]}).json()
    assert "H" not in {r["employee_id"] for r in done["results"]}
    db.expire_all()
    assert db.get(AppUser, hr.id).calibration_locked is hr_locked and db.get(AppUser, hr.id).role == "hr_partner"
    assert len(audits()) == before                                # no lock or unlock recorded for the HR account
    # An explicitly selected bulk action still includes HR partners.
    result = client.post(f"{URL}/bulk", json={"employee_ids": ["H"], "locked": not hr_locked}).json()
    assert result["counts"]["locked" if not hr_locked else "unlocked"] == 1


def test_documented_identity_correction_process(admin):
    """docs/WORKFORCE_FIELDS.md: deactivate, re-import the corrected mapping, then sign in or re-invite."""
    client, db, users, current, app = admin
    manager = users["manager"]
    _map(db, "M")
    old = db.scalar(select(EmployeeIdentity).where(EmployeeIdentity.employee_id == "M"))
    old.object_id = manager.object_id
    db.commit()
    assert client.put(f"{URL}/M", json={"locked": True}).status_code == 200
    new_object = str(uuid4())
    csv = "Employee ID,Entra Object ID" + chr(10) + f"M,{new_object}" + chr(10)
    # While the active account holds the old identity, the safeguard refuses the change.
    blocked = client.post("/api/admin/identity-mappings/preview", json={"csv": csv}).json()
    assert blocked["results"][0]["error_code"] == "account_identity_conflict"
    # 1. Deactivate the old account (its proxy grants are removed; its lock stays on that record).
    assert client.patch(f"/api/admin/users/{manager.id}", json={"active": False}).status_code == 200
    # 2. Import the corrected mapping.
    preview = client.post("/api/admin/identity-mappings/preview", json={"csv": csv}).json()
    assert preview["can_confirm"], preview
    assert client.post("/api/admin/identity-mappings/commit", json={"csv": csv, "sha256": preview["sha256"]}).status_code == 200
    # 3. The corrected identity signs in to a new default manager account: unlocked, until re-locked.
    fresh = resolve_account(db, TENANT, new_object)
    assert fresh is not None and fresh.id != manager.id and fresh.calibration_locked is False
    assert resolve_account(db, TENANT, manager.object_id) is None      # the old identity stays revoked
    row = next(r for r in listing(client)["rows"] if r["employee_id"] == "M")
    assert row["account_id"] == fresh.id and not row["calibration_locked"]
    assert client.put(f"{URL}/M", json={"locked": True}).json()["row"]["account_id"] == fresh.id
    # 4. The redundant deactivated record can then be removed (Batch 5).
    assert client.post(f"/api/admin/users/{manager.id}/remove", json={"confirmation": "REMOVE"}).status_code == 200


def test_unlock_never_overrides_deactivation_and_locked_views_still_work(admin):
    client, db, users, current, app = admin
    manager = users["manager"]
    assert client.put(f"{URL}/M", json={"locked": True}).status_code == 200
    # Locked: permitted saved-view settings still work, calibration in the view is refused.
    current["user"] = manager
    session_id = new_session(client)
    assert client.put(f"/api/sessions/{session_id}/exclusion-choices/A",
                      json={"hide_self": True, "hide_team": False}).status_code == 200
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == {"B", "H"}
    assert all(r.status_code == 403 for r in writes(client, "B", session_id))
    current["user"] = users["admin"]
    assert client.patch(f"/api/admin/users/{manager.id}", json={"active": False}).status_code == 200
    assert client.put(f"{URL}/M", json={"locked": False}).json()["status"] == "unlocked"
    db.expire_all()
    account = db.get(AppUser, manager.id)
    assert account.active is False and account.calibration_locked is False
