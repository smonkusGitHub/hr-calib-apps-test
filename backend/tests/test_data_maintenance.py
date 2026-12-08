"""Configure -> Data: Clear calibrated data and Reset data. Disposable fictional data only.

Fixture: the local prototype database, plus a fictional upload (employees 000001-000004, review years
2025 and 2026; 000001 -> 000002/000003 -> 000004). Never run against a working database.
"""
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app import data_maintenance as maintenance
from app.config import settings
from app.default_access import resolve_account
from app.models import (AccessAudit, AppUser, CalibrationEvent, CalibrationSession, Employee, EmployeeAssessment,
                        EmployeeIdentity, PublishedContent, ReviewCycle, ReviewDecision, TeamGrant, WorkforceSnapshot)
from app.prototype import TENANT
from test_prototype import login, pilot  # noqa: F401  (pytest fixture)
from test_revised_imports import commit_preview, files, request_body


@pytest.fixture
def loaded(pilot):
    """Two review years with moderation, a reason, an exclusion, a saved view, a proxy, a lock and mappings."""
    client, factory = pilot
    login(client)
    cycle = commit_preview(client, request_body(*files()))["current_cycle_id"]
    params = {"cycle_id": cycle}
    assert client.patch("/api/employees/000002/calibration", params=params,
                        json={"calibrated_rating": 5, "rationale": "Fictional stretch", "rationale_reason": "Additional evidence"}).status_code == 200
    assert client.put("/api/employees/000003/eligibility", params=params, json={"excluded": True, "reason": "Parental leave"}).status_code == 200
    assert client.put("/api/prototype/persona-mapping", json={"profile_id": "demo-finance-manager", "employee_id": "000001"}).status_code == 200
    assert client.put("/api/admin/users/demo-hr-partner/teams", json={"manager_employee_id": "000001", "can_calibrate": True}).status_code == 200
    assert client.post("/api/sessions", json={"name": "Fictional view", "manager_employee_id": "000001", "cycle_id": cycle}).status_code == 201
    assert client.put("/api/admin/users/demo-member-manager/calibration-lock", json={"locked": True}).status_code == 200
    with factory() as db:
        db.add(EmployeeIdentity(employee_id="000002", tenant_id=TENANT, object_id=str(uuid4()), updated_by="admin"))
        db.add(PublishedContent(key="about", data={"tabs": []}, revision=1))
        db.commit()
    return client, factory, cycle


def assessment(db, employee_id, cycle):
    return db.scalar(select(EmployeeAssessment).where(EmployeeAssessment.employee_id == employee_id, EmployeeAssessment.cycle_id == cycle))


def confirm(client, kind, word, token):
    path = "/api/admin/data/clear-calibrations" if kind == "clear" else "/api/admin/data/reset"
    return client.post(path, json={"confirmation": word, "token": token})


def preview(client, kind):
    response = client.get("/api/admin/data/clear-calibrations/preview" if kind == "clear" else "/api/admin/data/reset/preview")
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("kind", ["clear", "reset"])
def test_only_administrators_can_preview_or_run_either_action(loaded, kind):
    client, factory, cycle = loaded
    token = preview(client, kind)["token"]
    for profile in ("demo-finance-manager", "demo-hr-partner"):
        login(client, profile)
        assert client.get(f"/api/admin/data/{'clear-calibrations' if kind == 'clear' else 'reset'}/preview").status_code == 403
        assert confirm(client, kind, "CLEAR" if kind == "clear" else "RESET", token).status_code == 403
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Employee)) > 0


def test_clear_restores_every_year_keeps_exclusions_locks_and_evidence_and_records_reversals(loaded):
    client, factory, cycle = loaded
    data = preview(client, "clear")
    assert data["scope"] == "all_review_years" and data["locked_review_years"] == []
    assert data["counts"] == {"records_restored": 1, "ratings_restored": 1, "rationales_cleared": 1, "reasons_cleared": 1,
                              "review_flags_cleared": 0, "review_years": 3}   # prototype starter year + 2025 + 2026
    with factory() as db:
        before_events = db.scalar(select(func.count()).select_from(CalibrationEvent))
        before_sessions = db.scalar(select(func.count()).select_from(CalibrationSession))
    assert confirm(client, "clear", "RESET", data["token"]).status_code == 422          # the word is CLEAR
    response = confirm(client, "clear", "CLEAR", data["token"])
    assert response.status_code == 200, response.text
    with factory() as db:
        moderated = assessment(db, "000002", cycle)
        assert moderated.calibrated_rating == moderated.source["overall"]["value"]
        assert moderated.rationale == "" and moderated.moderated is False
        assert all(d.rationale_reason == "" for d in db.scalars(select(ReviewDecision)))
        excluded = db.get(ReviewDecision, (cycle, "000003"))
        assert excluded.excluded is True and excluded.exclusion_reason == "Parental leave"      # exclusion kept
        assert db.get(AppUser, "demo-member-manager").calibration_locked is True                # lock kept
        assert db.scalar(select(func.count()).select_from(WorkforceSnapshot)) == 4             # evidence kept
        assert db.scalar(select(func.count()).select_from(CalibrationSession)) == before_sessions
        assert db.scalar(select(TeamGrant).where(TeamGrant.user_id == "demo-hr-partner")) is not None
        events = list(db.scalars(select(CalibrationEvent).order_by(CalibrationEvent.id)))
        assert len(events) == before_events + 1                                                  # history retained, reversal added
        assert events[-1].rationale == maintenance.CLEARED_RATIONALE and events[-1].to_rating == moderated.source["overall"]["value"]
        audit = db.scalar(select(AccessAudit).where(AccessAudit.action == "calibrated_data_cleared"))
        assert audit.detail["scope"] == "all_review_years" and audit.detail["records_restored"] == 1
    assert preview(client, "clear")["counts"]["records_restored"] == 0


def test_clear_honours_review_locks_and_rejects_stale_previews(loaded):
    client, factory, cycle = loaded
    data = preview(client, "clear")
    # Any calibration change after the preview makes it stale.
    assert client.patch("/api/employees/000004/calibration", params={"cycle_id": cycle}, json={"calibrated_rating": 1, "rationale": "Later"}).status_code == 200
    response = confirm(client, "clear", "CLEAR", data["token"])
    assert response.status_code == 409 and "preview again" in response.json()["detail"]
    with factory() as db:
        db.get(ReviewCycle, cycle).locked = True
        db.commit()
    fresh = preview(client, "clear")
    assert fresh["locked_review_years"] == ["2026"]
    response = confirm(client, "clear", "CLEAR", fresh["token"])
    assert response.status_code == 409 and "Unlock" in response.json()["detail"]
    with factory() as db:
        assert assessment(db, "000002", cycle).rationale == "Fictional stretch"               # nothing changed


def test_reset_removes_imported_data_and_keeps_accounts_locks_settings_and_mappings(loaded):
    client, factory, cycle = loaded
    with factory() as db:
        accounts = {u.id: (u.role, u.active, u.calibration_locked, u.employee_id) for u in db.scalars(select(AppUser))}
        assert accounts["demo-finance-manager"][3] == "000001"
        stored = {model: db.scalar(select(func.count()).select_from(model)) for model in (Employee, EmployeeAssessment, CalibrationSession, TeamGrant, CalibrationEvent)}
    data = preview(client, "reset")
    deletes = data["deletes"]                                                                 # exact counts of what is stored
    assert deletes["Employee records (including inactive)"] == stored[Employee] >= 4
    assert deletes["PDP assessments (all review years)"] == stored[EmployeeAssessment] >= 8
    assert deletes["Saved views"] == stored[CalibrationSession] >= 1 and deletes["Team and proxy grants"] == stored[TeamGrant] >= 1
    assert deletes["Calibration history entries"] == stored[CalibrationEvent] >= 1
    assert deletes["Calibration history detail in the audit log"] >= 1
    assert data["kept"]["Employee-to-Entra identity mappings (reconnect on a later upload)"] == 1
    assert data["kept"]["Calibration-locked accounts"] == 1
    assert confirm(client, "reset", "CLEAR", data["token"]).status_code == 422             # the word is RESET
    response = confirm(client, "reset", "RESET", data["token"])
    assert response.status_code == 200, response.text
    with factory() as db:
        for model in (Employee, EmployeeAssessment, WorkforceSnapshot, CalibrationEvent, CalibrationSession, TeamGrant, ReviewDecision):
            assert db.scalar(select(func.count()).select_from(model)) == 0, model.__tablename__
        assert {c.id for c in db.scalars(select(ReviewCycle))} == {"prototype-2026"}          # prototype keeps its starter year
        assert {u.id: (u.role, u.active, u.calibration_locked, u.employee_id) for u in db.scalars(select(AppUser))} == accounts
        assert db.get(EmployeeIdentity, "000002") is not None
        assert db.get(PublishedContent, "about") is not None
        assert db.scalar(select(AccessAudit).where(AccessAudit.action.in_(maintenance.HISTORY_AUDIT_ACTIONS))) is None
        assert db.scalar(select(AccessAudit).where(AccessAudit.action == "application_data_reset")).detail["identity_mappings_retained"] is True
        assert db.scalar(select(AccessAudit).where(AccessAudit.action == "calibration_lock")) is not None   # other audit kept


def test_retained_links_grant_nothing_until_the_same_employees_are_uploaded_again(loaded, monkeypatch):
    client, factory, cycle = loaded
    monkeypatch.setattr(settings, "default_manager_access", True)
    with factory() as db:
        mapped = db.get(EmployeeIdentity, "000002").object_id
        assert resolve_account(db, TENANT, mapped) is not None                               # default manager while current
        db.rollback()
    data = preview(client, "reset")
    assert confirm(client, "reset", "RESET", data["token"]).status_code == 200
    login(client, "demo-finance-manager")                                                    # linked to 000001, now absent
    assert client.get("/api/employees").json() == []
    assert client.get("/api/me").json()["scope"]["status"] == "mapped_employee_not_current"
    with factory() as db:
        default = db.scalar(select(AppUser).where(AppUser.employee_id == "000002"))
        assert resolve_account(db, TENANT, mapped) is None                                   # retained mapping grants nothing
    login(client)
    commit_preview(client, request_body(*files(years=("2026",))))                             # same employees again
    login(client, "demo-finance-manager")
    assert {e["employee_id"] for e in client.get("/api/employees").json()} == {"000002", "000003", "000004"}
    with factory() as db:
        renewed = resolve_account(db, TENANT, mapped)
        assert renewed is not None and renewed.employee_id == "000002"                       # mapping reconnected
        if default is not None:
            assert renewed.id == default.id


def test_company_mode_reset_removes_every_review_year(loaded, monkeypatch):
    client, factory, cycle = loaded
    monkeypatch.setattr(settings, "prototype_mode", False)
    with factory() as db:
        token = maintenance.reset_preview(db)["token"]
        maintenance.reset_data(db, db.get(AppUser, "demo-administrator"), "RESET", token)
        db.commit()
        assert db.scalar(select(func.count()).select_from(ReviewCycle)) == 0
        assert db.scalar(select(func.count()).select_from(AppUser)) > 0


def test_a_failure_part_way_leaves_everything_unchanged(loaded, monkeypatch):
    client, factory, cycle = loaded
    data = preview(client, "reset")
    calls = {"n": 0}
    original = maintenance.bump_revision

    def failing(db):
        calls["n"] += 1
        raise RuntimeError("Fictional failure after the deletes")
    monkeypatch.setattr(maintenance, "bump_revision", failing)
    with pytest.raises(RuntimeError):
        confirm(client, "reset", "RESET", data["token"])
    monkeypatch.setattr(maintenance, "bump_revision", original)
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Employee)) > 0                    # rolled back
        assert db.scalar(select(func.count()).select_from(EmployeeAssessment)) > 0
    assert calls["n"] == 1
