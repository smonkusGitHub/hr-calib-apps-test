"""Comparison "direct reports plus descendants" groups from authorised hierarchy metadata. Fictional data only.

Fixture hierarchy (test_access): CEO -> M -> A -> B, M -> H, CEO -> OTHER -> C.
Tests add: B -> E (a deeper level), M -> A2 -> F, OTHER -> C2.
"""
import pytest

from app.models import Employee, TeamGrant
from app.seed import generate_records
from test_access import workspace  # noqa: F401  (pytest fixture)


def _add(db, *pairs):
    for (employee_id, parent), row in zip(pairs, generate_records()[20:]):
        row.pop("objectives")
        db.add(Employee(**{**row, "employee_id": employee_id, "employee_name": f"Person {employee_id}", "manager_employee_id": parent}))
    db.commit()


@pytest.fixture
def org(workspace):
    client, db, users, current, app = workspace
    _add(db, ("E", "B"), ("A2", "M"), ("F", "A2"), ("C2", "OTHER"))
    return workspace


def groups(client, **params):
    response = client.get("/api/comparison-groups", params=params)
    assert response.status_code == 200, response.text
    body = response.json()
    return {g["head_id"]: g for g in body["groups"]}, body["members"]


def by_head(members):
    result: dict[str, set[str]] = {}
    for employee_id, head in members.items():
        result.setdefault(head, set()).add(employee_id)
    return result


def test_each_direct_report_heads_their_complete_descendant_team(org):
    client, db, users, current, app = org
    heads, members = groups(client)                       # manager M, native team
    assert set(heads) == {"A", "A2", "H"}
    assert by_head(members) == {"A": {"A", "B", "E"}, "A2": {"A2", "F"}, "H": {"H"}}
    assert heads["A"] == {"head_id": "A", "name": db.get(Employee, "A").employee_name, "hidden": False, "is_root": False}
    assert "M" not in members and "M" not in heads        # never the viewer's own record


def test_peer_proxy_managers_combine_their_direct_report_columns(org):
    client, db, users, current, app = org
    hr = users["hr"]
    db.add_all([TeamGrant(user_id=hr.id, manager_employee_id="M", can_calibrate=False),
                TeamGrant(user_id=hr.id, manager_employee_id="OTHER", can_calibrate=False)])
    db.commit()
    current["user"] = hr
    heads, members = groups(client)
    # M's direct reports (A, A2, H) and OTHER's (C, C2) side by side; nothing falls "outside".
    assert by_head(members) == {"A": {"A", "B", "E"}, "A2": {"A2", "F"}, "C": {"C"}, "C2": {"C2"}}
    # H is the HR partner's own record: never a member, so no H column is created.
    assert "H" not in members and "H" not in heads
    assert "M" not in heads and "OTHER" not in heads and "CEO" not in heads
    # The proxy perspective narrows to one root's direct reports.
    heads, members = groups(client, root="OTHER")
    assert by_head(members) == {"C": {"C"}, "C2": {"C2"}}


def test_overlapping_grants_never_duplicate_people_or_columns(org):
    client, db, users, current, app = org
    hr = users["hr"]
    db.add_all([TeamGrant(user_id=hr.id, manager_employee_id="M", can_calibrate=False),
                TeamGrant(user_id=hr.id, manager_employee_id="A", can_calibrate=False)])   # A's team is inside M's
    db.commit()
    current["user"] = hr
    heads, members = groups(client)
    assert by_head(members) == {"A": {"A", "B", "E"}, "A2": {"A2", "F"}}   # each person once, under M's columns
    assert sorted(members) == sorted(set(members))


def test_hidden_direct_report_keeps_a_named_column_without_their_own_record(org):
    client, db, users, current, app = org
    session = client.post("/api/sessions", json={"name": "Hidden head", "manager_employee_id": "M"}).json()["id"]
    for employee_id in ("A", "B"):                         # hide A and the intermediate manager B
        assert client.put(f"/api/sessions/{session}/exclusions/{employee_id}", json={"hidden": True}).status_code == 200
    visible = {e["employee_id"] for e in client.get("/api/employees", params={"session_id": session}).json()}
    assert "A" not in visible and "B" not in visible and "E" in visible
    heads, members = groups(client, session_id=session)
    assert heads["A"]["hidden"] is True and heads["A"]["name"] == db.get(Employee, "A").employee_name
    assert members["E"] == "A"                             # still grouped under A through hidden B
    assert "A" not in members and "B" not in members       # hidden records are never members
    assert set(members) == visible                         # members are exactly the visible records


def test_a_fully_hidden_team_creates_no_column(org):
    client, db, users, current, app = org
    session = client.post("/api/sessions", json={"name": "Hidden team", "manager_employee_id": "M"}).json()["id"]
    r = client.put(f"/api/sessions/{session}/exclusions/A2", json={"hidden": True, "scope": "team", "include_self": True})
    assert r.status_code == 200, r.text
    heads, members = groups(client, session_id=session)
    assert "A2" not in heads and "F" not in members


def test_groups_never_reveal_people_outside_the_authorised_scope(org):
    client, db, users, current, app = org
    heads, members = groups(client)                       # manager M
    outside = {"CEO", "OTHER", "C", "C2", "M"}
    assert not outside & set(heads) and not outside & set(members)
    names = {g["name"] for g in heads.values()}
    assert not {db.get(Employee, e).employee_name for e in outside} & names
    # Another team's root, or a root below nobody's grant, is refused rather than revealed.
    assert client.get("/api/comparison-groups", params={"root": "OTHER"}).status_code == 404
    assert client.get("/api/comparison-groups", params={"root": "UNKNOWN"}).status_code == 404
    current["user"] = users["other"]
    heads, members = groups(client)
    assert by_head(members) == {"C": {"C"}, "C2": {"C2"}}


def test_session_and_perspective_must_be_authorised(org):
    client, db, users, current, app = org
    session = client.post("/api/sessions", json={"name": "Private view", "manager_employee_id": "M"}).json()["id"]
    current["user"] = users["other"]
    assert client.get("/api/comparison-groups", params={"session_id": session}).status_code == 404
    current["user"] = users["manager"]
    # A descendant manager inside the account's own authorised tree may be chosen as the perspective (Batch 7),
    # but never a manager outside it.
    heads, members = groups(client, session_id=session, root="A")
    assert set(heads) == {"B"} and set(members) == {"B", "E"}
    assert client.get("/api/comparison-groups", params={"root": "OTHER"}).status_code == 404
    assert client.get("/api/comparison-groups", params={"root": "C2"}).status_code == 404
    assert client.get("/api/comparison-groups", params={"root": "H"}).status_code == 404      # in the tree, but no reports
    heads, members = groups(client, session_id=session, root="M")
    assert set(heads) == {"A", "A2", "H"}


def test_inactive_accounts_are_refused(org):
    client, db, users, current, app = org
    users["manager"].active = False
    db.commit()
    assert client.get("/api/comparison-groups").status_code == 403


def test_administrator_groups_from_the_top_of_the_hierarchy(org):
    client, db, users, current, app = org
    current["user"] = users["admin"]
    heads, members = groups(client)
    assert by_head(members) == {"CEO": {"CEO"}, "M": {"M", "A", "B", "E", "H", "A2", "F"}, "OTHER": {"OTHER", "C", "C2"}}
    assert heads["CEO"]["is_root"] is True and heads["M"]["is_root"] is False
    heads, members = groups(client, root="M")
    assert by_head(members) == {"A": {"A", "B", "E"}, "A2": {"A2", "F"}, "H": {"H"}}


def test_inactive_employees_are_left_out_of_groups(org):
    client, db, users, current, app = org
    db.get(Employee, "A2").active = False
    db.commit()
    heads, members = groups(client)
    assert "A2" not in heads and "F" not in members        # F's manager left; F is not visible either
