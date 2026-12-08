"""Employee -> Entra identity mapping import. Fictional people and IDs only.

Fixture hierarchy (test_access): CEO -> M -> A -> B, M -> H, CEO -> OTHER -> C.
Accounts: manager(M), hr(H), other(OTHER), admin(no employee).
"""
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app import prototype
from app.config import settings
from app.models import AccessAudit, AppUser, Employee, EmployeeIdentity, TeamGrant
from test_access import TENANT, workspace  # noqa: F401  (pytest fixture)
from test_prototype import login, pilot  # noqa: F401  (pytest fixture)

SPA_CLIENT = "33333333-3333-4333-8333-333333333333"
OID_A, OID_B, OID_C = (str(uuid4()) for _ in range(3))


@pytest.fixture
def admin(workspace, monkeypatch):  # noqa: F811
    client, db, users, current, app = workspace
    monkeypatch.setattr(settings, "entra_spa_client_id", SPA_CLIENT)
    current["user"] = users["admin"]
    return client, db, users, current


def csv(*rows, header="Employee ID,Entra Object ID"):
    return "\n".join([header, *(",".join(row) for row in rows)]) + "\n"


def preview(client, text):
    response = client.post("/api/admin/identity-mappings/preview", json={"csv": text})
    assert response.status_code == 200, response.text
    return response.json()


def confirm(client, text, status=200):
    sha = preview(client, text)["sha256"]
    response = client.post("/api/admin/identity-mappings/commit", json={"csv": text, "sha256": sha})
    assert response.status_code == status, response.text
    return response.json()


def test_mapping_import_is_administrator_only(admin):
    client, db, users, current = admin
    for role in ("manager", "hr"):
        current["user"] = users[role]
        assert client.get("/api/admin/identity-mappings").status_code == 403
        assert client.post("/api/admin/identity-mappings/preview", json={"csv": csv(("A", OID_A))}).status_code == 403
        assert client.post("/api/admin/identity-mappings/commit", json={"csv": csv(("A", OID_A)), "sha256": "0" * 64}).status_code == 403
    assert db.scalar(select(func.count()).select_from(EmployeeIdentity)) == 0


@pytest.mark.parametrize("text", ["", "Employee,Object\nA,x\n", "Employee ID,Entra Object ID,Extra\nA,x,y\n", "Employee ID,Entra Object ID\n"])
def test_wrong_columns_or_empty_files_are_refused(admin, text):
    client, *_ = admin
    response = client.post("/api/admin/identity-mappings/preview", json={"csv": text or " "})
    assert response.status_code == 422


def test_preview_classifies_every_row_without_saving(admin):
    client, db, users, current = admin
    db.get(Employee, "C").active = False
    db.commit()
    result = preview(client, csv(
        ("A", OID_A.upper()),            # add (case normalised)
        ("B", "not-a-guid"),             # invalid
        ("NOPE", OID_B),                 # no such employee
        ("C", OID_C),                    # not current
        ("CEO", SPA_CLIENT),             # the app's client ID, not a user
        ("OTHER", str(uuid4())), ("OTHER", str(uuid4())),   # employee twice
    ))
    by_row = {r["row"]: r for r in result["results"]}
    assert by_row[2]["status"] == "add" and by_row[2]["object_id"] == OID_A
    assert [by_row[n]["error_code"] for n in (3, 4, 5, 6, 7, 8)] == [
        "invalid_object_id", "employee_not_found", "employee_not_current", "application_id_not_user",
        "duplicate_employee_in_file", "duplicate_employee_in_file"]
    assert result["counts"] == {"add": 1, "change": 0, "unchanged": 0, "error": 6}
    assert result["can_confirm"] is False
    assert db.scalar(select(func.count()).select_from(EmployeeIdentity)) == 0
    # A file with errors can't be confirmed; nothing is saved.
    sha = result["sha256"]
    bad = csv(("A", OID_A.upper()), ("B", "not-a-guid"), ("NOPE", OID_B), ("C", OID_C), ("CEO", SPA_CLIENT),
              ("OTHER", str(uuid4())), ("OTHER", str(uuid4())))
    assert client.post("/api/admin/identity-mappings/commit", json={"csv": bad, "sha256": sha}).status_code in (409, 422)
    assert db.scalar(select(func.count()).select_from(EmployeeIdentity)) == 0


def test_same_object_id_for_two_employees_is_refused(admin):
    client, *_ = admin
    result = preview(client, csv(("A", OID_A), ("B", OID_A)))
    assert {r["error_code"] for r in result["results"]} == {"duplicate_object_in_file"}


def test_confirm_saves_audits_and_repeating_the_import_is_safe(admin):
    client, db, users, current = admin
    text = csv(("A", OID_A), ("B", OID_B))
    assert confirm(client, text)["counts"] == {"add": 2, "change": 0, "unchanged": 0, "error": 0}
    stored = dict(db.execute(select(EmployeeIdentity.employee_id, EmployeeIdentity.object_id)).all())
    assert stored == {"A": OID_A, "B": OID_B}
    audit = db.scalar(select(AccessAudit).where(AccessAudit.action == "identity_mappings_imported"))
    assert audit.actor_id == users["admin"].id and audit.detail["add"] == 2
    again = preview(client, text)
    assert again["counts"] == {"add": 0, "change": 0, "unchanged": 2, "error": 0} and again["can_confirm"] is False
    assert client.get("/api/admin/identity-mappings").json() == {"current_employees": 7, "mapped": 2}


def test_confirm_refuses_a_file_that_differs_from_the_preview(admin):
    client, db, *_ = admin
    sha = preview(client, csv(("A", OID_A)))["sha256"]
    response = client.post("/api/admin/identity-mappings/commit", json={"csv": csv(("A", OID_B)), "sha256": sha})
    assert response.status_code == 409
    assert db.scalar(select(func.count()).select_from(EmployeeIdentity)) == 0


def test_changes_and_omitted_rows(admin):
    client, db, *_ = admin
    confirm(client, csv(("A", OID_A), ("B", OID_B)))
    # A later file without B: B's mapping stays. A changes to a new identity.
    result = confirm(client, csv(("A", OID_C)))
    assert result["counts"]["change"] == 1
    stored = dict(db.execute(select(EmployeeIdentity.employee_id, EmployeeIdentity.object_id)).all())
    assert stored == {"A": OID_C, "B": OID_B}


def test_an_identity_already_mapped_to_another_employee_is_a_conflict(admin):
    client, *_ = admin
    confirm(client, csv(("A", OID_A)))
    result = preview(client, csv(("B", OID_A)))
    assert result["results"][0]["error_code"] == "object_mapped_to_other_employee"


def test_existing_account_identities_are_protected(admin):
    client, db, users, current = admin
    manager = users["manager"]           # account for employee M with its own object ID
    # Mapping M to a different identity would contradict the existing account.
    assert preview(client, csv(("M", str(uuid4()))))["results"][0]["error_code"] == "account_identity_conflict"
    # Mapping someone else to the manager's account identity is also refused.
    assert preview(client, csv(("A", manager.object_id)))["results"][0]["error_code"] == "account_identity_conflict"
    # Mapping M to the account's own identity is fine.
    assert preview(client, csv(("M", manager.object_id)))["results"][0]["status"] == "add"


def test_importing_mappings_grants_no_access_roles_or_team_permissions(admin):
    client, db, users, current = admin
    before_users = sorted((u.id, u.role, u.active, u.employee_id, u.object_id) for u in db.scalars(select(AppUser)))
    confirm(client, csv(("A", OID_A), ("B", OID_B), ("CEO", OID_C)))
    after_users = sorted((u.id, u.role, u.active, u.employee_id, u.object_id) for u in db.scalars(select(AppUser)))
    assert after_users == before_users
    assert db.scalar(select(func.count()).select_from(TeamGrant)) == 0


def test_employee_search_returns_the_imported_identity_and_accounts_must_match_it(admin):
    client, db, users, current = admin
    confirm(client, csv(("A", OID_A)))
    people = {p["employee_id"]: p for p in client.get("/api/admin/people", params={"q": "A"}).json()["people"]}
    assert people["A"]["entra_object_id"] == OID_A
    assert people["B"]["entra_object_id"] is None          # missing mapping is explicit
    # Creating an account for A with a different Object ID is refused; with the mapped one it works.
    wrong = client.post("/api/admin/users", json={"tenant_id": TENANT, "object_id": str(uuid4()), "role": "manager", "employee_id": "A"})
    assert wrong.status_code == 409 and OID_A in wrong.json()["detail"]
    right = client.post("/api/admin/users", json={"tenant_id": TENANT, "object_id": OID_A, "role": "manager", "employee_id": "A"})
    assert right.status_code == 201, right.text
    assert db.get(AppUser, right.json()["id"]).role == "manager"      # role still chosen explicitly
    # Re-linking an existing account to an employee with a different imported identity is refused.
    confirm(client, csv(("B", OID_B)))
    assert client.patch(f"/api/admin/users/{users['other'].id}", json={"employee_id": "B"}).status_code == 409


def test_workforce_uploads_keep_identity_mappings(pilot):
    client, factory = pilot
    login(client)
    workforce, pdp = prototype.fixture("base")
    first = client.post("/api/imports/preview", json={"workforce_csv": workforce.decode(), "pdp_csv": pdp.decode(), "cycle": "2026"}).json()
    assert client.post(f"/api/imports/{first['id']}/commit", json={"activate": True}).status_code == 200
    with factory() as db:
        employee_id = db.scalar(select(Employee.employee_id).where(Employee.active.is_(True)).limit(1))
    confirm(client, csv((employee_id, OID_A)))
    again = client.post("/api/imports/preview", json={"workforce_csv": workforce.decode(), "pdp_csv": pdp.decode(), "cycle": "2027"}).json()
    assert client.post(f"/api/imports/{again['id']}/commit", json={"activate": True}).status_code == 200
    with factory() as db:
        assert db.get(EmployeeIdentity, employee_id).object_id == OID_A
