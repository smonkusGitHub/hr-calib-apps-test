from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.auth import require_user
from app.config import settings
from app.database import Base, get_db
from app.main import create_app
from app.models import AccessAudit, AppUser, CalibrationEvent, CalibrationSession, Employee, SessionExclusion, SessionMember, TeamGrant
from app.seed import generate_records

TENANT = "12345678-1234-1234-1234-123456789012"


@pytest.fixture
def workspace(monkeypatch):
    monkeypatch.setattr(settings, "entra_tenant_id", TENANT)
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as db:
        parents = {"CEO": None, "M": "CEO", "A": "M", "B": "A", "H": "M", "OTHER": "CEO", "C": "OTHER"}
        for (employee_id, parent), row in zip(parents.items(), generate_records()):
            row.pop("objectives")
            db.add(Employee(**{**row, "employee_id": employee_id, "manager_employee_id": parent}))
        db.flush()
        users = {}
        for key, role, employee in [("manager", "manager", "M"), ("hr", "hr_partner", "H"),
                                    ("other", "manager", "OTHER"), ("admin", "administrator", None)]:
            users[key] = AppUser(id=str(uuid4()), tenant_id=TENANT, object_id=str(uuid4()),
                                 employee_id=employee, role=role, active=True)
            db.add(users[key])
        db.commit()
        current = {"user": users["manager"]}
        app = create_app()
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[require_user] = lambda: current["user"]
        with TestClient(app) as client:
            yield client, db, users, current, app
    engine.dispose()


def ids(response):
    assert response.status_code == 200, response.text
    return {row["employee_id"] for row in response.json()}


def new_session(client):
    r = client.post("/api/sessions", json={"name": "Leadership calibration", "manager_employee_id": "M"})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_session_creator_can_archive_without_deleting_ratings_or_exclusions(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)
    assert client.patch("/api/employees/A/calibration", params={"session_id": session_id},
                        json={"calibrated_rating": 4, "rationale": "Retain this decision"}).status_code == 200
    assert client.put(f"/api/sessions/{session_id}/exclusions/B", json={"hidden": True}).status_code == 200
    assert client.put(f"/api/sessions/{session_id}/members", json={"user_id": users["hr"].id, "can_manage": True}).status_code == 200
    assert client.get("/api/sessions").json()[0]["can_remove"] is True
    current["user"] = users["hr"]
    assert client.get("/api/sessions").json()[0]["can_remove"] is False
    assert client.delete(f"/api/sessions/{session_id}").status_code == 403
    current["user"] = users["other"]
    assert client.delete(f"/api/sessions/{session_id}").status_code == 404
    current["user"] = users["manager"]
    assert client.delete(f"/api/sessions/{session_id}").status_code == 204
    assert client.get("/api/sessions").json() == []
    assert client.get("/api/employees", params={"session_id": session_id}).status_code == 404
    assert client.patch("/api/employees/A/calibration", params={"session_id": session_id}, json={"calibrated_rating": 2}).status_code == 404
    assert db.get(CalibrationSession, session_id).active is False
    assert db.get(Employee, "A").rating_overall_calibrated == 4 and db.get(Employee, "A").rationale == "Retain this decision"
    assert db.scalar(select(CalibrationEvent).where(CalibrationEvent.session_id == session_id)) is not None
    assert db.scalar(select(SessionExclusion).where(SessionExclusion.session_id == session_id)) is not None
    assert db.scalar(select(SessionMember).where(SessionMember.session_id == session_id)) is not None
    assert db.scalar(select(AccessAudit).where(AccessAudit.action == "session_archived")).target_id == session_id
    assert ids(client.get("/api/employees")) == {"A", "B", "H"}


def test_administrator_can_remove_another_users_session(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)
    current["user"] = users["admin"]
    assert client.get("/api/sessions").json()[0]["can_remove"] is True
    assert client.delete(f"/api/sessions/{session_id}").status_code == 204
    assert db.get(CalibrationSession, session_id) is not None
    current["user"] = users["manager"]
    assert client.get("/api/sessions").json() == []


def test_manager_all_descendants_excludes_self_and_other_teams(workspace):
    client, db, users, current, app = workspace
    assert ids(client.get("/api/employees")) == {"A", "B", "H"}
    for hidden in ["M", "CEO", "C", "OTHER", "nonexistent"]:
        assert client.get(f"/api/employees/{hidden}").status_code == 404
        assert client.patch(f"/api/employees/{hidden}/calibration", json={"calibrated_rating": 4}).status_code == 404
        assert client.post(f"/api/employees/{hidden}/revert").status_code == 404
    assert client.get("/api/metrics/movement").json()["total"] == 3
    assert client.get("/api/health").json()["employee_count"] == 3
    row = client.get("/api/employees/A").json()
    assert row["age"] == db.get(Employee, "A").age
    assert row["gender"] == db.get(Employee, "A").gender
    assert client.get("/api/employees").headers["cache-control"] == "no-store"


def test_hr_requires_explicit_grants_and_never_sees_own_record(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["hr"]
    assert ids(client.get("/api/employees")) == set()
    assert client.put(f"/api/admin/users/{users['hr'].id}/teams", json={"manager_employee_id": "M"}).status_code == 403
    current["user"] = users["admin"]
    response = client.put(f"/api/admin/users/{users['hr'].id}/teams", json={"manager_employee_id": "M"})
    assert response.status_code == 200
    current["user"] = users["hr"]
    assert ids(client.get("/api/employees")) == {"A", "B"}
    previous_scope = client.get("/api/sessions").headers["x-access-revision"]
    assert client.patch("/api/employees/B/calibration", json={"calibrated_rating": 4}).status_code == 200
    assert client.get("/api/employees/H").status_code == 404
    current["user"] = users["admin"]
    assert ids(client.get("/api/employees")) == {"CEO", "M", "A", "B", "H", "OTHER", "C"}
    client.delete(f"/api/admin/users/{users['hr'].id}/teams/M")
    current["user"] = users["hr"]
    assert ids(client.get("/api/employees")) == set()
    assert client.get("/api/sessions").headers["x-access-revision"] != previous_scope


def test_read_only_proxy_cannot_calibrate_or_revert(workspace):
    client, db, users, current, app = workspace
    current["user"] = users["admin"]
    client.put(f"/api/admin/users/{users['hr'].id}/teams", json={"manager_employee_id": "M", "can_calibrate": False})
    current["user"] = users["hr"]
    assert ids(client.get("/api/employees")) == {"A", "B"}
    assert client.patch("/api/employees/A/calibration", json={"calibrated_rating": 4}).status_code == 404
    assert client.post("/api/employees/A/revert").status_code == 404


def test_hidden_employee_absent_from_all_session_reads_writes_and_counts(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)
    url = f"/api/sessions/{session_id}/exclusions/A"
    assert client.put(url, json={"hidden": True}).status_code == 200
    params = {"session_id": session_id}
    assert ids(client.get("/api/employees", params=params)) == {"B", "H"}
    assert client.get("/api/employees/A", params=params).status_code == 404
    assert client.patch("/api/employees/A/calibration", params=params, json={"calibrated_rating": 4}).status_code == 404
    assert client.post("/api/employees/A/revert", params=params).status_code == 404
    assert client.get("/api/metrics/movement", params=params).json()["total"] == 2
    assert client.get("/api/health", params=params).json()["employee_count"] == 2
    assert ids(client.get("/api/employees")) == {"A", "B", "H"}
    assert client.get(f"/api/sessions/{session_id}/exclusions").json() == ["A"]
    row = client.get("/api/employees/B", params=params).json()
    # Saved views hide assessments, not reporting relationships: B still reports to A, and the chain
    # continues through hidden A to the view's root M. A's own record stays out of every response.
    assert row["reports_to"] == db.get(Employee, "B").reports_to != "Manager withheld for session"
    assert row["manager_employee_id"] == "A" and row["ancestor_ids"] == ["A", "M"]
    listed = client.get("/api/employees", params=params).json()
    assert "A" not in {r["employee_id"] for r in listed}
    assert next(r for r in listed if r["employee_id"] == "B")["ancestor_ids"] == ["A", "M"]
    candidates = client.get(f"/api/sessions/{session_id}/candidates").json()
    assert {r["employee_id"] for r in candidates} == {"A", "B", "H"}
    employee = db.get(Employee, "A")
    match = next(r for r in candidates if r["employee_id"] == "A")
    assert match["position_title"] == employee.position_title
    assert match["department"] == employee.department
    assert {r["employee_id"] for r in candidates if r["hidden"]} == {"A"}
    assert client.put(url, json={"hidden": False}).status_code == 200
    assert ids(client.get("/api/employees", params=params)) == {"A", "B", "H"}
    assert db.scalar(select(AccessAudit).where(AccessAudit.action == "session_hide")) is not None


def test_session_membership_never_expands_personal_scope(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)
    current["user"] = users["other"]
    assert client.get("/api/employees", params={"session_id": session_id}).status_code == 404
    current["user"] = users["manager"]
    client.put(f"/api/sessions/{session_id}/members", json={"user_id": users["other"].id})
    current["user"] = users["other"]
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == set()
    assert client.put(f"/api/sessions/{session_id}/exclusions/A", json={"hidden": True}).status_code == 404
    assert client.put(f"/api/sessions/{session_id}/exclusions/A", json={"hidden": True, "scope": "team"}).status_code == 404


@pytest.mark.parametrize("include_self", [True, False])
def test_team_exclusion_hides_every_level_once_and_preserves_other_views(workspace, include_self):
    client, db, users, current, app = workspace
    row = generate_records()[0]
    row.pop("objectives")
    db.add(Employee(**{**row, "employee_id": "D", "manager_employee_id": "B"}))
    db.commit()
    session_id = new_session(client)
    url = f"/api/sessions/{session_id}/exclusions/A"
    expected = {"A", "B", "D"} if include_self else {"B", "D"}
    candidates = client.get(f"/api/sessions/{session_id}/candidates").json()
    candidate = next(r for r in candidates if r["employee_id"] == "A")
    assert candidate["descendant_count"] == candidate["visible_descendant_count"] == 2
    body = {"hidden": True, "scope": "team", "include_self": include_self}
    result = client.put(url, json=body)
    assert result.status_code == 200
    assert set(result.json()["employee_ids"]) == expected
    assert result.json()["revision"] == 2  # One atomic operation for the whole selection.
    assert client.put(url, json=body).status_code == 200
    assert set(client.get(f"/api/sessions/{session_id}/exclusions").json()) == expected
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == {"A", "B", "D", "H"} - expected
    assert client.get("/api/metrics/movement", params={"session_id": session_id}).json()["total"] == 4 - len(expected)
    for employee_id in expected:
        assert client.get(f"/api/employees/{employee_id}", params={"session_id": session_id}).status_code == 404
    assert ids(client.get("/api/employees")) == {"A", "B", "D", "H"}
    current["user"] = users["admin"]
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == {"A", "B", "D", "H"} - expected
    candidate = next(r for r in client.get(f"/api/sessions/{session_id}/candidates").json() if r["employee_id"] == "A")
    assert candidate["descendant_count"] == 2 and candidate["visible_descendant_count"] == 0
    assert client.put(f"/api/sessions/{session_id}/exclusions/B", json={"hidden": False}).status_code == 200
    assert set(client.get(f"/api/sessions/{session_id}/exclusions").json()) == expected - {"B"}
    event = db.scalar(select(AccessAudit).where(AccessAudit.action == "session_hide"))
    assert set(event.detail["employee_ids"]) == expected


def test_team_exclusion_keeps_hr_own_record_out_of_targets_and_counts(workspace):
    client, db, users, current, app = workspace
    row = generate_records()[0]
    row.pop("objectives")
    db.add(Employee(**{**row, "employee_id": "D", "manager_employee_id": "B"}))
    users["hr"].employee_id = "B"
    db.add(TeamGrant(user_id=users["hr"].id, manager_employee_id="M", can_calibrate=True))
    db.commit()
    session_id = new_session(client)
    client.put(f"/api/sessions/{session_id}/members", json={"user_id": users["hr"].id, "can_manage": True})
    current["user"] = users["hr"]
    candidates = client.get(f"/api/sessions/{session_id}/candidates").json()
    assert {r["employee_id"] for r in candidates} == {"A", "D", "H"}
    assert next(r for r in candidates if r["employee_id"] == "A")["descendant_count"] == 1
    result = client.put(f"/api/sessions/{session_id}/exclusions/A", json={"hidden": True, "scope": "team"})
    assert set(result.json()["employee_ids"]) == {"A", "D"}
    assert client.put(f"/api/sessions/{session_id}/exclusions/B", json={"hidden": True, "scope": "team"}).status_code == 404
    assert client.put(f"/api/sessions/{session_id}/exclusions/OTHER", json={"hidden": True, "scope": "team"}).status_code == 404
    current["user"] = users["admin"]
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == {"B", "H"}


def test_team_exclusions_reject_empty_selection_and_bulk_restore_without_changes(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)
    url = f"/api/sessions/{session_id}/exclusions/B"
    for body in [{"hidden": True, "scope": "team", "include_self": False},
                 {"hidden": True, "scope": "employee", "include_self": False},
                 {"hidden": False, "scope": "team"}]:
        assert client.put(url, json=body).status_code == 422
    assert client.get(f"/api/sessions/{session_id}/exclusions").json() == []
    assert db.get(CalibrationSession, session_id).revision == 1


def test_saved_row_choices_preserve_overlapping_sources_and_can_stay_unchecked(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)
    base = f"/api/sessions/{session_id}/exclusion-choices"
    def update(root, self, team):
        result = client.put(f"{base}/{root}", json={"hide_self": self, "hide_team": team})
        assert result.status_code == 200
        return {r["employee_id"]: r for r in result.json()["candidates"]}
    rows = update("A", True, True)
    assert rows["A"]["selected"] and rows["A"]["hide_self"] and rows["A"]["hide_team"]
    assert rows["B"]["hidden"] and not rows["B"]["selected"] and rows["B"]["inherited_hidden"]
    update("B", True, False)
    rows = update("A", False, False)
    assert rows["A"]["selected"] and not rows["A"]["hidden"]  # Row remains configurable.
    assert rows["B"]["hidden"] and rows["B"]["hide_self"]
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == {"A", "H"}
    update("A", True, True)
    assert client.delete(f"{base}/A").status_code == 200
    assert client.get(f"/api/sessions/{session_id}/exclusions").json() == ["B"]
    assert client.delete(f"{base}/B").status_code == 200
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == {"A", "B", "H"}


def test_team_only_saved_row_and_independent_self_changes(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)
    url = f"/api/sessions/{session_id}/exclusion-choices/A"
    result = client.put(url, json={"hide_self": False, "hide_team": True})
    rows = {r["employee_id"]: r for r in result.json()["candidates"]}
    assert rows["A"]["selected"] and not rows["A"]["hidden"] and rows["A"]["hide_team"]
    assert rows["A"]["team_hidden_count"] == 1
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == {"A", "H"}
    client.put(url, json={"hide_self": True, "hide_team": False})
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == {"B", "H"}
    assert client.get("/api/employees/A", params={"session_id": session_id}).status_code == 404


def test_stale_checkbox_update_or_removal_does_not_overwrite_saved_choices(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)
    url = f"/api/sessions/{session_id}/exclusion-choices/A"
    assert client.put(url, json={"hide_self": True, "hide_team": False, "expected_revision": 1}).status_code == 200
    assert client.put(url, json={"hide_self": False, "hide_team": True, "expected_revision": 1}).status_code == 409
    assert client.delete(url, params={"expected_revision": 1}).status_code == 409
    assert client.get(f"/api/sessions/{session_id}/exclusions").json() == ["A"]
    assert db.get(CalibrationSession, session_id).revision == 2


def test_row_updates_cannot_restore_outside_hr_scope(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)
    url = f"/api/sessions/{session_id}/exclusion-choices/A"
    current["user"] = users["admin"]
    client.put(url, json={"hide_self": True, "hide_team": True})
    users["hr"].employee_id = "B"
    db.add(TeamGrant(user_id=users["hr"].id, manager_employee_id="M", can_calibrate=True)); db.commit()
    client.put(f"/api/sessions/{session_id}/members", json={"user_id": users["hr"].id, "can_manage": True})
    current["user"] = users["hr"]
    response = client.put(url, json={"hide_self": False, "hide_team": False})
    assert response.status_code == 200
    assert not next(r for r in response.json()["candidates"] if r["employee_id"] == "A")["hide_team"]
    assert client.delete(url).status_code == 403
    assert client.put(f"/api/sessions/{session_id}/exclusion-choices/B", json={"hide_self": True, "hide_team": True}).status_code == 404
    current["user"] = users["admin"]
    assert client.get(f"/api/sessions/{session_id}/exclusions").json() == ["B"]


def test_session_exclusion_applies_to_administrator_participant(workspace):
    client, db, users, current, app = workspace
    session_id = new_session(client)
    client.put(f"/api/sessions/{session_id}/exclusions/A", json={"hidden": True})
    current["user"] = users["admin"]
    assert ids(client.get("/api/employees", params={"session_id": session_id})) == {"B", "H"}


def test_calibration_and_rationale_audit_identifies_actor(workspace):
    client, db, users, current, app = workspace
    client.patch("/api/employees/A/calibration", json={"rationale": "Review evidence"})
    event = db.scalar(select(CalibrationEvent).where(CalibrationEvent.employee_id == "A"))
    assert event.actor_id == users["manager"].id
    assert event.rationale == "Review evidence"


def test_revoked_invitation_and_untrusted_identity_headers_are_denied(workspace, monkeypatch):
    client, db, users, current, app = workspace
    app.dependency_overrides.pop(require_user)
    for route in ["/api/employees", "/api/employees/A", "/api/metrics/movement", "/api/health", "/api/sessions"]:
        assert client.get(route, headers={"X-MS-CLIENT-PRINCIPAL-ID": users["manager"].object_id}).status_code == 401
    monkeypatch.setattr("app.auth.verify_access_token", lambda _: {"tid": TENANT, "oid": users["manager"].object_id})
    assert client.get("/api/employees", headers={"Authorization": "Bearer test"}).status_code == 200
    users["manager"].active = False
    db.commit()
    assert client.get("/api/employees", headers={"Authorization": "Bearer test"}).status_code == 403
    assert client.get("/healthz").json() == {"status": "ok"}


def test_session_edit_metadata_matches_owner_admin_and_member_permissions(workspace):
    client, db, users, current, _ = workspace
    session_id = new_session(client)
    assert client.get("/api/sessions").json()[0]["can_prepare"] is True
    client.put(f"/api/sessions/{session_id}/members", json={"user_id": users["hr"].id, "can_manage": False})
    current["user"] = users["hr"]
    assert client.get("/api/sessions").json()[0]["can_prepare"] is False
    assert client.get(f"/api/sessions/{session_id}/candidates").status_code == 404
    current["user"] = users["manager"]
    client.put(f"/api/sessions/{session_id}/members", json={"user_id": users["hr"].id, "can_manage": True})
    current["user"] = users["hr"]
    shared = client.get("/api/sessions").json()[0]
    assert shared["can_prepare"] is True and shared["can_remove"] is False
    current["user"] = users["admin"]
    assert client.get("/api/sessions").json()[0]["can_prepare"] is True
