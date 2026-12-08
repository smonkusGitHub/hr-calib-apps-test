"""End-to-end Entra sign-in to manager scope, through the real token verification and require_user.

Mirrors adding a manager account in production (fictional people and IDs only):
- "Head of People" (employee 900001) manages "Remuneration Lead" (900002), who manages 900003.
- 900001 reports to 900000. The Remuneration Lead already has an administrator account.
- The manager account is linked by Entra tenant + object ID and employee_id; never by email or name.
"""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import create_app
from app.models import AppUser, Employee
from app.seed import generate_records
from test_auth import TENANT, token_factory  # noqa: F401  (pytest fixture)

HEAD_OID = "35173b79-0000-4000-8000-000000000001"   # fictional
LEAD_OID = "e0e446b3-0000-4000-8000-000000000002"   # fictional


@pytest.fixture
def org(token_factory):  # noqa: F811
    make, _ = token_factory
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    db = Session(engine, expire_on_commit=False)
    people = {"900000": ("Chief People Officer", None), "900001": ("Head of People", "900000"),
              "900002": ("Remuneration Lead", "900001"), "900003": ("Reward Analyst", "900002"),
              "900009": ("Elsewhere Manager", "900000")}
    for (employee_id, (name, parent)), row in zip(people.items(), generate_records()):
        row.pop("objectives")
        db.add(Employee(**{**row, "employee_id": employee_id, "employee_name": name, "manager_employee_id": parent}))
    db.add(AppUser(id=str(uuid4()), tenant_id=TENANT, object_id=LEAD_OID, employee_id=None,
                   role="administrator", active=True))
    db.commit()
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db  # real require_user and token verification
    with TestClient(app) as client:
        yield client, db, make
    db.close()
    engine.dispose()


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def ids(response):
    assert response.status_code == 200, response.text
    return {row["employee_id"] for row in response.json()}


def test_valid_entra_sign_in_without_an_account_gets_no_employee_access(org):
    client, db, make = org
    token = make(oid=HEAD_OID)
    assert client.get("/api/me", headers=bearer(token)).status_code == 403
    assert client.get("/api/employees", headers=bearer(token)).status_code == 403


def test_manager_account_linked_by_object_id_and_employee_id_sees_only_her_reporting_line(org):
    client, db, make = org
    # What an administrator (or the SQL insert) creates: tenant + object ID + employee_id + role.
    db.add(AppUser(id=str(uuid4()), tenant_id=TENANT, object_id=HEAD_OID, employee_id="900001",
                   role="manager", active=True))
    db.commit()
    token = make(oid=HEAD_OID)
    me = client.get("/api/me", headers=bearer(token)).json()
    assert me["role"] == "manager" and me["employee_id"] == "900001"
    assert me["scope"] == {"status": "ok", "employee_count": 2}
    # Her direct and indirect reports; not herself, her own manager, or another team.
    assert ids(client.get("/api/employees", headers=bearer(token))) == {"900002", "900003"}
    assert client.get("/api/employees/900002", headers=bearer(token)).status_code == 200
    for out_of_scope in ("900001", "900000", "900009"):
        assert client.get(f"/api/employees/{out_of_scope}", headers=bearer(token)).status_code == 404
    # The Remuneration Lead's own administrator account is unaffected: still organisation-wide.
    assert len(ids(client.get("/api/employees", headers=bearer(make(oid=LEAD_OID))))) == 5


def test_expired_wrong_tenant_or_deactivated_tokens_are_refused(org):
    client, db, make = org
    db.add(AppUser(id=str(uuid4()), tenant_id=TENANT, object_id=HEAD_OID, employee_id="900001",
                   role="manager", active=True))
    db.commit()
    past = datetime.now(timezone.utc) - timedelta(hours=2)
    expired = make(oid=HEAD_OID, iat=past, nbf=past, exp=past + timedelta(minutes=5))
    assert client.get("/api/employees", headers=bearer(expired)).status_code == 401
    other_tenant = make(oid=HEAD_OID, tid="99999999-9999-4999-8999-999999999999")
    assert client.get("/api/employees", headers=bearer(other_tenant)).status_code == 401
    user = db.query(AppUser).filter_by(object_id=HEAD_OID).one()
    user.active = False
    db.commit()
    assert client.get("/api/employees", headers=bearer(make(oid=HEAD_OID))).status_code == 403
