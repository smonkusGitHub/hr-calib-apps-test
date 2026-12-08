from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app import main, prototype
from app.config import settings
from app.database import Base, get_db
from app.models import AppUser, ImportBatch, PrototypeAssessment


@pytest.fixture
def pilot(tmp_path, monkeypatch):
    path = tmp_path / "prototype.sqlite"
    monkeypatch.setattr(prototype, "PROTOTYPE_DB", path)
    monkeypatch.setattr(settings, "database_url", f"sqlite:///{path}")
    monkeypatch.setattr(settings, "prototype_mode", True)
    monkeypatch.setattr(settings, "prototype_hosting", "local")
    monkeypatch.setattr(settings, "seed_demo_data", False)
    for name in ["entra_tenant_id", "entra_audience", "entra_spa_client_id", "entra_api_scope"]:
        monkeypatch.setattr(settings, name, "")
    monkeypatch.delenv("WEBSITE_SITE_NAME", raising=False)
    engine = create_engine(settings.sqlalchemy_url, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(main, "SessionLocal", factory)
    app = main.create_app()
    def database():
        with factory() as db:
            yield db
    app.dependency_overrides[get_db] = database
    with TestClient(app) as client:
        yield client, factory
    engine.dispose()


def login(client, profile="demo-administrator"):
    response = client.post("/api/prototype/login", json={"profile_id": profile})
    assert response.status_code == 200, response.text
    assert response.json()["authentication"] == "simulated"
    client.headers["Authorization"] = "Bearer " + response.json()["access_token"]


def ids(client, **params):
    response = client.get("/api/employees", params=params)
    assert response.status_code == 200, response.text
    return {row["employee_id"] for row in response.json()}


def test_local_mode_requires_isolation_and_no_employer_configuration(pilot, monkeypatch):
    assert prototype.validate_mode() is None
    monkeypatch.setattr(settings, "database_url", "sqlite:///other.db")
    with pytest.raises(RuntimeError, match="isolated"):
        main.create_app()
    monkeypatch.setattr(settings, "database_url", f"sqlite:///{prototype.PROTOTYPE_DB}")
    monkeypatch.setattr(settings, "entra_tenant_id", "employer-tenant")
    with pytest.raises(RuntimeError, match="employer identity"):
        main.create_app()
    monkeypatch.setattr(settings, "entra_tenant_id", "")
    monkeypatch.setenv("WEBSITE_SITE_NAME", "azure-app")
    with pytest.raises(RuntimeError, match="Azure App Service"):
        main.create_app()


def test_azure_mode_requires_dedicated_storage_and_app_service(pilot, monkeypatch):
    monkeypatch.setattr(settings, "prototype_hosting", "azure")
    with pytest.raises(RuntimeError, match="Azure prototype requires"):
        prototype.validate_mode()
    monkeypatch.setenv("WEBSITE_SITE_NAME", "calibration-pilot-example")
    with pytest.raises(RuntimeError, match="dedicated synthetic"):
        prototype.validate_mode()
    monkeypatch.setattr(prototype, "PROTOTYPE_DB", prototype.AZURE_PROTOTYPE_DB)
    monkeypatch.setattr(settings, "database_url", f"sqlite:///{prototype.AZURE_PROTOTYPE_DB}")
    prototype.validate_mode()
    monkeypatch.setattr(settings, "database_url", "postgresql://existing-server/calibration")
    with pytest.raises(RuntimeError, match="isolated"):
        prototype.validate_mode()




def test_production_hides_prototype_routes_and_rejects_its_token(pilot, monkeypatch):
    client, _ = pilot
    login(client)
    monkeypatch.setattr(settings, "prototype_mode", False)
    assert client.get("/api/prototype/profiles").status_code == 404
    assert client.post("/api/prototype/login", json={"profile_id": "demo-administrator"}).status_code == 404
    assert client.get("/api/employees").status_code == 401
    assert client.get("/api/auth/config").status_code == 503


@pytest.mark.parametrize("profile,expected", [
    ("demo-finance-manager", {"DEMO-LEAD", "DEMO-A1", "DEMO-A2", "DEMO-A3"}),
    ("demo-member-manager", {"DEMO-B1", "DEMO-B2"}),
    ("demo-hr-partner", {"DEMO-LEAD", "DEMO-A1", "DEMO-A2", "DEMO-A3"}),
    ("demo-administrator", {p[0] for p in prototype.PEOPLE}),
])
def test_personas_use_actual_server_scopes(pilot, profile, expected):
    client, _ = pilot
    login(client, profile)
    assert ids(client) == expected
    assert client.get("/api/health").json()["employee_count"] == len(expected)
    if profile != "demo-administrator":
        own = next(p["employee_id"] for p in prototype.PROFILES if p["id"] == profile)
        assert client.get(f"/api/employees/{own}").status_code == 404
        assert client.get("/api/prototype/audit").status_code == 403
        assert client.post("/api/prototype/imports/blob-arrival").status_code == 403


def test_anonymous_and_invalid_tokens_cannot_retrieve_data(pilot):
    client, _ = pilot
    assert client.get("/api/auth/config").json()["identity"] == "simulated"
    assert client.get("/api/employees").status_code == 401
    assert client.post("/api/prototype/login", json={"profile_id": "unknown"}).status_code == 404
    login(client)
    client.headers["Authorization"] += "corrupt"
    assert client.get("/api/employees").status_code == 401


def test_synthetic_workforce_pdp_fields_are_exposed_without_pay_or_birth_date(pilot):
    client, factory = pilot
    login(client, "demo-finance-manager")
    row = client.get("/api/employees/DEMO-A1").json()
    assert row["function"] == "Finance"
    assert row["team"] == "Finance pilot team"
    assert row["fte"] == "1"
    assert row["review_cycle"] == prototype.CYCLE_NAME
    assert row["objectives"][0]["weight"] == 12.5
    assert row["objectives"][0]["self_rating"] == 3
    assert row["objectives"][0]["metric"] == "A fictional measurable outcome"
    assert row["age"] is not None and row["gender"] is not None
    with factory() as db:
        data = db.get(PrototypeAssessment, "DEMO-A1").data
        assert not {"salary", "pay", "date_of_birth", "birth_date"} & data.keys()


def test_session_exclusion_changes_outputs_and_can_be_restored(pilot):
    client, _ = pilot
    login(client, "demo-finance-manager")
    session_id = "demo-finance-session"
    before = client.get("/api/sessions").json()[0]["revision"]
    path = f"/api/sessions/{session_id}/exclusions/DEMO-A1"
    assert client.put(path, json={"hidden": True}).status_code == 200
    assert client.get("/api/sessions").json()[0]["revision"] > before
    assert ids(client, session_id=session_id) == {"DEMO-LEAD", "DEMO-A2", "DEMO-A3"}
    assert client.get("/api/metrics/movement", params={"session_id": session_id}).json()["total"] == 3
    assert client.get("/api/employees/DEMO-A1", params={"session_id": session_id}).status_code == 404
    assert client.patch("/api/employees/DEMO-A1/calibration", params={"session_id": session_id}, json={"calibrated_rating": 5}).status_code == 404
    assert "DEMO-A1" in ids(client)
    candidates = client.get(f"/api/sessions/{session_id}/candidates").json()
    assert any(row["employee_id"] == "DEMO-A1" and row["hidden"] for row in candidates)
    login(client)  # Administrators also honour the presentation exclusions.
    assert "DEMO-A1" not in ids(client, session_id=session_id)
    assert client.put(path, json={"hidden": False}).status_code == 200
    assert "DEMO-A1" in ids(client, session_id=session_id)


def test_upload_preview_commit_preserves_moderation_and_is_idempotent(pilot):
    client, factory = pilot
    login(client)
    client.patch("/api/employees/DEMO-A1/calibration", json={"calibrated_rating": 4, "rationale": "Synthetic moderation evidence"})
    workforce, pdp = prototype.fixture("refresh")
    response = client.post("/api/prototype/imports/preview", json={"workforce_csv": workforce.decode(), "pdp_csv": pdp.decode()})
    assert response.status_code == 200, response.text
    batch = response.json()
    assert batch["status"] == "validated"
    assert batch["changes"] == [{"employee_id": "DEMO-A1", "previous": 3, "incoming": 5}]
    assert client.get("/api/employees/DEMO-A1").json()["rating_overall_current"] == 3
    result = client.post(f"/api/prototype/imports/{batch['id']}/commit")
    assert result.status_code == 200, result.text
    assert result.json()["review_required"] == ["DEMO-A1"]
    row = client.get("/api/employees/DEMO-A1").json()
    assert row["rating_overall_current"] == 5
    assert row["rating_overall_calibrated"] == 4
    assert row["rationale"] == "Synthetic moderation evidence"
    assert row["objectives"][0]["rating"] == 5
    assert client.post(f"/api/prototype/imports/{batch['id']}/commit").json()["idempotent"] is True
    with factory() as db:
        assert db.get(ImportBatch, batch["id"]).status == "committed"


def test_blob_simulation_shares_validation_and_invalid_batches_cannot_commit(pilot):
    client, _ = pilot
    login(client)
    batch = client.post("/api/prototype/imports/blob-arrival?variant=invalid").json()
    assert batch["source"] == "simulated_blob"
    assert batch["status"] == "rejected"
    assert any(i["code"] == "pdp_employee_not_in_workforce" for i in batch["validation"]["issues"])
    assert client.post(f"/api/prototype/imports/{batch['id']}/commit").status_code == 409
    assert client.get("/api/employees/DEMO-A1").json()["rating_overall_current"] == 3


def test_arbitrary_real_data_is_rejected_before_staging(pilot):
    client, factory = pilot
    login(client)
    workforce, pdp = prototype.fixture()
    response = client.post("/api/prototype/imports/preview", json={"workforce_csv": workforce.decode().replace("DEMO-A1", "REAL-EMPLOYEE"), "pdp_csv": pdp.decode()})
    assert response.status_code == 422
    assert "only approved test sample" in response.json()["detail"]
    with factory() as db:
        assert db.scalar(select(ImportBatch.id)) is None
    assert client.post("/api/prototype/imports/preview", content=b"x" * 250_001).status_code == 413


def test_hr_read_only_scope_and_revocation_take_effect(pilot):
    client, _ = pilot
    login(client)
    path = "/api/admin/users/demo-hr-partner/teams"
    assert client.put(path, json={"manager_employee_id": "DEMO-MEM", "can_calibrate": False}).status_code == 200
    login(client, "demo-hr-partner")
    assert {"DEMO-B1", "DEMO-B2"} <= ids(client)
    revision = client.get("/api/sessions").headers["x-access-revision"]
    assert client.patch("/api/employees/DEMO-B1/calibration", json={"calibrated_rating": 4}).status_code == 404
    login(client)
    assert client.delete(path + "/DEMO-MEM").status_code == 204
    login(client, "demo-hr-partner")
    assert "DEMO-B1" not in ids(client)
    assert client.get("/api/sessions").headers["x-access-revision"] != revision


def test_admin_audit_view_records_rationale_changes_without_source_narratives(pilot):
    client, _ = pilot
    login(client)
    client.patch("/api/employees/DEMO-A1/calibration", json={"rationale": "Private synthetic rationale"})
    client.post("/api/prototype/imports/blob-arrival")
    response = client.get("/api/prototype/audit")
    assert response.status_code == 200
    assert {row["action"] for row in response.json()} >= {"rationale_updated", "prototype_batch_staged"}
    event = next(row for row in response.json() if row["action"] == "rationale_updated")
    assert event["detail"]["rationale"] == "Private synthetic rationale"
    assert "Synthetic manager evidence" not in response.text


def test_seed_keeps_existing_synthetic_decisions_and_refuses_foreign_records(pilot):
    client, factory = pilot
    login(client)
    client.patch("/api/employees/DEMO-A1/calibration", json={"calibrated_rating": 5})
    with factory() as db:
        prototype.seed_prototype(db)
        user = db.get(AppUser, "demo-finance-manager")
        user.active = False
        db.commit()
    assert client.get("/api/employees/DEMO-A1").json()["rating_overall_calibrated"] == 5
    login(client, "demo-finance-manager")
    assert client.get("/api/employees").status_code == 403
    # A database must still contain the precise generated employee population.
    from app.models import Employee
    with factory() as db:
        db.delete(db.get(Employee, "DEMO-B2")); db.commit()
        with pytest.raises(RuntimeError, match="unexpected records"):
            prototype.seed_prototype(db)
