"""Saved-view Self/Team exclusions keep the reporting structure needed to find and group descendants.

Fictional hierarchy (invented data only):
    CEO -> L (the saved view's manager) -> D1 -> G1 -> GG1
                                         -> D2 -> G2
                                         -> D3 -> G3
           OTHER -> C   (an unrelated team)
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
from app.models import AppUser, Employee
from app.seed import generate_records

TENANT = "12345678-1234-1234-1234-123456789012"
PARENTS = {"CEO": None, "L": "CEO", "D1": "L", "G1": "D1", "GG1": "G1", "D2": "L", "G2": "D2",
           "D3": "L", "G3": "D3", "OTHER": "CEO", "C": "OTHER"}
TEAM = {"D1", "G1", "GG1", "D2", "G2", "D3", "G3"}


@pytest.fixture
def luke(monkeypatch):
    monkeypatch.setattr(settings, "entra_tenant_id", TENANT)
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as db:
        for (employee_id, parent), row in zip(PARENTS.items(), generate_records()):
            row.pop("objectives")
            db.add(Employee(**{**row, "employee_id": employee_id, "manager_employee_id": parent}))
        users = {key: AppUser(id=str(uuid4()), tenant_id=TENANT, object_id=str(uuid4()), employee_id=employee,
                              role=role, active=True)
                 for key, role, employee in [("admin", "administrator", None), ("luke", "manager", "L")]}
        db.add_all(users.values())
        db.commit()
        current = {"user": users["admin"]}
        app = create_app()
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[require_user] = lambda: current["user"]
        with TestClient(app) as client:
            response = client.post("/api/sessions", json={"name": "Luke's team view", "manager_employee_id": "L"})
            assert response.status_code == 201, response.text
            yield client, db, users, current, response.json()["id"]
    engine.dispose()


def choose(client, session_id, employee_id, hide_self, hide_team):
    response = client.put(f"/api/sessions/{session_id}/exclusion-choices/{employee_id}",
                          json={"hide_self": hide_self, "hide_team": hide_team})
    assert response.status_code == 200, response.text


def rows(client, session_id):
    response = client.get("/api/employees", params={"session_id": session_id, "summary": True})
    assert response.status_code == 200, response.text
    return {row["employee_id"]: row for row in response.json()}


@pytest.mark.parametrize("hide_self,hide_team,expected", [
    (False, False, TEAM),
    (True, False, TEAM - {"D1"}),
    (False, True, TEAM - {"G1", "GG1"}),
    (True, True, TEAM - {"D1", "G1", "GG1"}),
])
def test_each_self_team_combination(luke, hide_self, hide_team, expected):
    client, db, users, current, session_id = luke
    choose(client, session_id, "D1", hide_self, hide_team)
    assert set(rows(client, session_id)) == expected
    # Population agrees across the employee list, movement totals and Comparison grouping.
    assert client.get("/api/metrics/movement", params={"session_id": session_id}).json()["total"] == len(expected)
    groups = client.get("/api/comparison-groups", params={"session_id": session_id}).json()
    assert set(groups["members"]) == expected


def test_self_only_on_all_three_direct_reports_keeps_descendants_traversable(luke):
    client, db, users, current, session_id = luke
    for head in ("D1", "D2", "D3"):
        choose(client, session_id, head, True, False)
    found = rows(client, session_id)
    assert set(found) == {"G1", "GG1", "G2", "G3"}
    # Real manager IDs and names are kept, and every chain reaches the view's manager L.
    assert found["G1"]["manager_employee_id"] == "D1"
    assert found["G1"]["reports_to"] == db.get(Employee, "G1").reports_to
    assert found["G1"]["ancestor_ids"] == ["D1", "L"]
    assert found["GG1"]["ancestor_ids"] == ["G1", "D1", "L"]
    assert found["G3"]["ancestor_ids"] == ["D3", "L"]
    # Nothing above the view's root, and nobody from the unrelated team, appears in the structure.
    assert all(set(row["ancestor_ids"]) <= TEAM | {"L"} for row in found.values())
    # Hidden heads' own records stay out of every read.
    for head in ("D1", "D2", "D3"):
        assert client.get(f"/api/employees/{head}", params={"session_id": session_id}).status_code == 404
    groups = client.get("/api/comparison-groups", params={"session_id": session_id}).json()
    assert {(g["head_id"], g["hidden"]) for g in groups["groups"]} == {("D1", True), ("D2", True), ("D3", True)}
    assert groups["members"] == {"G1": "D1", "GG1": "D1", "G2": "D2", "G3": "D3"}
    # Hidden heads' ratings do not enter aggregates.
    assert client.get("/api/metrics/movement", params={"session_id": session_id}).json()["total"] == 4


def test_overlapping_exclusions_survive_clearing_one_rule(luke):
    client, db, users, current, session_id = luke
    choose(client, session_id, "D1", False, True)    # hides G1 and GG1
    choose(client, session_id, "G1", True, False)    # hides G1 again by its own rule
    choose(client, session_id, "D2", True, True)
    assert set(rows(client, session_id)) == {"D1", "D3", "G3"}
    choose(client, session_id, "D1", False, False)   # clear D1's Team rule only
    assert set(rows(client, session_id)) == {"D1", "GG1", "D3", "G3"}   # G1 still hidden by its own rule
    assert rows(client, session_id)["GG1"]["ancestor_ids"] == ["G1", "D1", "L"]
    assert client.delete(f"/api/sessions/{session_id}/exclusion-choices/G1").status_code == 200
    assert set(rows(client, session_id)) == {"D1", "G1", "GG1", "D3", "G3"}


def test_manager_viewing_own_saved_view_gains_no_records_outside_their_team(luke):
    client, db, users, current, session_id = luke
    choose(client, session_id, "D1", True, False)
    current["user"] = users["luke"]
    # The administrator's view is not shared with Luke, so a fresh view of his own team is used.
    response = client.post("/api/sessions", json={"name": "Own team", "manager_employee_id": "L"})
    own = response.json()["id"]
    choose(client, own, "D1", True, False)
    found = rows(client, own)
    assert set(found) == TEAM - {"D1"}
    assert "L" not in found                           # his own record is never returned
    assert all(set(row["ancestor_ids"]) <= TEAM | {"L"} for row in found.values())
    # Outside a saved view the chain is unchanged: only people he may see.
    plain = {r["employee_id"]: r for r in client.get("/api/employees", params={"summary": True}).json()}
    assert plain["G1"]["ancestor_ids"] == ["D1"]
