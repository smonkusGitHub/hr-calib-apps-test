from fastapi.testclient import TestClient
import pytest

from app.main import app
from app.auth import require_user
from app.models import AppUser


@pytest.fixture()
def client():
    # Existing demo API checks use an explicit test-only administrator identity.
    app.dependency_overrides[require_user] = lambda: AppUser(
        id="test-admin", tenant_id="test", object_id="test", role="administrator", active=True)
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.pop(require_user, None)


def test_health_and_seed(client: TestClient):
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["employee_count"] == 100


def test_list_employees_shape(client: TestClient):
    response = client.get("/api/employees")
    assert response.status_code == 200
    rows = response.json()
    assert len(rows) == 100
    first = rows[0]
    assert first["employee_id"].startswith("EMP-")
    assert "rating_overall_calibrated" in first
    assert "rating_overall_last_year" in first
    assert len(first["objectives"]) == 4


def test_calibration_persists_and_reverts(client: TestClient):
    listing = client.get("/api/employees").json()
    target = next(row for row in listing if row["rating_overall_current"] == 3)
    emp_id = target["employee_id"]

    updated = client.patch(
        f"/api/employees/{emp_id}/calibration",
        json={"calibrated_rating": 4, "rationale": "Delivered stretch outcomes."},
    )
    assert updated.status_code == 200
    assert updated.json()["rating_overall_calibrated"] == 4
    assert updated.json()["rationale"] == "Delivered stretch outcomes."

    again = client.get(f"/api/employees/{emp_id}").json()
    assert again["rating_overall_calibrated"] == 4

    reverted = client.post(f"/api/employees/{emp_id}/revert")
    assert reverted.status_code == 200
    assert reverted.json()["rating_overall_calibrated"] == 3
    assert reverted.json()["rationale"] == ""


def test_movement_endpoint(client: TestClient):
    response = client.get("/api/metrics/movement")
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 100
    assert body["verdict"] in {"Improved", "Flat", "Declined", "No data"}
