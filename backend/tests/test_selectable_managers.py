"""Managers and HR partners can choose any manager inside their authorised trees (Batch 7). Fictional data only.

    CEO -> R -> M1 -> M2 -> M3 -> X
               M1 -> HRP -> Z        (HRP is the HR partner's own record, inside the granted tree)
          R -> P -> Q
    CEO -> OUT -> O1                 (outside every grant)

The HR partner holds view-only grants for R and (overlapping) M1. Choosing a manager only narrows the view.
"""
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.auth import require_user
from app.config import settings
from app.database import Base, get_db
from app.main import create_app
from app.models import AppUser, Employee, TeamGrant
from app.seed import generate_records

TENANT = "12345678-1234-1234-1234-123456789012"
PARENTS = {"CEO": None, "R": "CEO", "M1": "R", "M2": "M1", "M3": "M2", "X": "M3", "HRP": "M1", "Z": "HRP",
           "P": "R", "Q": "P", "OUT": "CEO", "O1": "OUT"}
TREE_MANAGERS = {"R", "M1", "M2", "M3", "HRP", "P"}


@pytest.fixture
def tree(monkeypatch):
    monkeypatch.setattr(settings, "entra_tenant_id", TENANT)
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as db:
        for (employee_id, parent), row in zip(PARENTS.items(), generate_records()):
            row.pop("objectives")
            db.add(Employee(**{**row, "employee_id": employee_id, "manager_employee_id": parent}))
        users = {key: AppUser(id=str(uuid4()), tenant_id=TENANT, object_id=str(uuid4()), employee_id=employee, role=role, active=True)
                 for key, role, employee in [("hr", "hr_partner", "HRP"), ("manager", "manager", "R"), ("admin", "administrator", None)]}
        db.add_all(users.values())
        db.flush()
        db.add_all([TeamGrant(user_id=users["hr"].id, manager_employee_id="R", can_calibrate=False),
                    TeamGrant(user_id=users["hr"].id, manager_employee_id="M1", can_calibrate=False)])
        db.commit()
        current = {"user": users["hr"]}
        app = create_app()
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[require_user] = lambda: current["user"]
        with TestClient(app) as client:
            yield client, db, users, current
    engine.dispose()


def team_ids(client):
    response = client.get("/api/teams")
    assert response.status_code == 200, response.text
    ids = [row["employee_id"] for row in response.json()]
    assert len(ids) == len(set(ids))            # overlapping grants never duplicate a manager
    return set(ids)


def employee_ids(client, session_id=None):
    params = {"session_id": session_id} if session_id else {}
    response = client.get("/api/employees", params={**params, "summary": True})
    assert response.status_code == 200, response.text
    return {row["employee_id"] for row in response.json()}


def test_hr_partner_can_choose_every_manager_inside_the_granted_trees(tree):
    client, db, users, current = tree
    assert team_ids(client) == TREE_MANAGERS                       # several levels below the root; not OUT
    current["user"] = users["manager"]
    assert team_ids(client) == TREE_MANAGERS                       # a manager's own tree works the same way
    current["user"] = users["admin"]
    assert team_ids(client) == TREE_MANAGERS | {"CEO", "OUT"}       # administrators: unchanged, every manager


def test_choosing_a_descendant_manager_narrows_the_session_and_survives_reopening(tree):
    client, db, users, current = tree
    created = client.post("/api/sessions", json={"name": "Deep team", "manager_employee_id": "M2"})
    assert created.status_code == 201, created.text
    session_id = created.json()["id"]
    assert employee_ids(client, session_id) == {"M3", "X"}
    reopened = next(s for s in client.get("/api/sessions").json() if s["id"] == session_id)
    assert reopened["manager_employee_id"] == "M2"
    assert employee_ids(client, session_id) == {"M3", "X"}
    groups = client.get("/api/comparison-groups", params={"root": "M2"}).json()
    assert {g["head_id"] for g in groups["groups"]} == {"M3"}


def test_managers_outside_the_authorised_trees_are_refused(tree):
    client, db, users, current = tree
    for root in ("OUT", "O1", "CEO"):
        assert client.post("/api/sessions", json={"name": "Not mine", "manager_employee_id": root}).status_code == 403
        assert client.get("/api/comparison-groups", params={"root": root}).status_code == 404
    assert "O1" not in employee_ids(client)


def test_own_record_stays_excluded_when_their_own_team_is_chosen(tree):
    client, db, users, current = tree
    assert "HRP" in team_ids(client)
    session_id = client.post("/api/sessions", json={"name": "My reports", "manager_employee_id": "HRP"}).json()["id"]
    assert employee_ids(client, session_id) == {"Z"}
    session_id = client.post("/api/sessions", json={"name": "Above me", "manager_employee_id": "M1"}).json()["id"]
    assert "HRP" not in employee_ids(client, session_id)
    assert "HRP" not in employee_ids(client)


def test_self_hidden_leader_stays_selectable_with_descendants_connected(tree):
    client, db, users, current = tree
    session_id = client.post("/api/sessions", json={"name": "R view", "manager_employee_id": "R"}).json()["id"]
    hidden = client.put(f"/api/sessions/{session_id}/exclusion-choices/M1", json={"hide_self": True, "hide_team": False})
    assert hidden.status_code == 200, hidden.text
    assert "M1" in team_ids(client)
    rows = {r["employee_id"]: r for r in client.get("/api/employees", params={"session_id": session_id, "summary": True}).json()}
    assert "M1" not in rows and rows["M2"]["ancestor_ids"] == ["M1", "R"]
    groups = client.get("/api/comparison-groups", params={"session_id": session_id, "root": "M1"}).json()
    assert {g["head_id"] for g in groups["groups"]} == {"M2", "HRP"}
    assert "HRP" not in groups["members"] and groups["members"]["Z"] == "HRP"   # own record: heading only, never a member
    top = client.get("/api/comparison-groups", params={"session_id": session_id}).json()
    assert ("M1", True) in {(g["head_id"], g["hidden"]) for g in top["groups"]}


def test_view_only_grants_and_calibration_locks_still_apply_to_a_chosen_manager(tree):
    client, db, users, current = tree
    session_id = client.post("/api/sessions", json={"name": "Deep team", "manager_employee_id": "M2"}).json()["id"]
    change = lambda: client.patch("/api/employees/X/calibration", params={"session_id": session_id}, json={"calibrated_rating": 2})
    assert change().status_code == 404                              # view-only grants: no write scope
    for grant in db.query(TeamGrant).filter(TeamGrant.user_id == users["hr"].id):
        grant.can_calibrate = True
    users["hr"].calibration_locked = True
    db.commit()
    assert change().status_code == 403                              # locked: refused however the team is chosen
    assert team_ids(client) == TREE_MANAGERS                        # navigation is unchanged by the lock
