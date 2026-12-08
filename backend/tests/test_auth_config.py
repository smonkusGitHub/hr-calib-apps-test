from fastapi.testclient import TestClient
import pytest
from pydantic import ValidationError

from app import main
from app.config import Settings, settings


def configure_entra(monkeypatch):
    monkeypatch.setattr(settings, "prototype_mode", False)
    monkeypatch.setattr(settings, "entra_tenant_id", "11111111-1111-4111-8111-111111111111")
    monkeypatch.setattr(settings, "entra_audience", "22222222-2222-4222-8222-222222222222")
    monkeypatch.setattr(settings, "entra_spa_client_id", "33333333-3333-4333-8333-333333333333")
    monkeypatch.setattr(settings, "entra_api_scope", "api://22222222-2222-4222-8222-222222222222/access_as_user")


def test_auth_config_defaults_idle_timeout_to_thirty_minutes(monkeypatch):
    configure_entra(monkeypatch)
    body = TestClient(main.create_app()).get("/api/auth/config").json()
    assert body["idle_timeout_minutes"] == 30
    assert body["scope"].endswith("/access_as_user")


def test_auth_config_reports_configured_idle_timeout(monkeypatch):
    configure_entra(monkeypatch)
    monkeypatch.setattr(settings, "idle_timeout_minutes", 15)
    assert TestClient(main.create_app()).get("/api/auth/config").json()["idle_timeout_minutes"] == 15


@pytest.mark.parametrize("minutes", [0, 1, 481])
def test_idle_timeout_must_be_sensible(minutes):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, idle_timeout_minutes=minutes)
