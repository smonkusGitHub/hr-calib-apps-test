"""Isolation guards for simulated login on the dedicated PostgreSQL review site."""
import importlib.util
from pathlib import Path

import pytest

from app import prototype
from app.config import settings


@pytest.fixture
def review(monkeypatch):
    values = dict(deployment_profile="development", prototype_mode=True,
                  prototype_hosting="azure_postgres", seed_demo_data=False,
                  review_database_name="calibration_review_test", review_site_name="calibration-review-test",
                  review_database_host="test.postgres.database.azure.com",
                  database_url="postgresql://calibration_review_test_app:test-only@test.postgres.database.azure.com/calibration_review_test?sslmode=verify-full",
                  entra_tenant_id="", entra_audience="", entra_spa_client_id="", entra_api_scope="")
    for key, value in values.items():
        monkeypatch.setattr(settings, key, value)
    monkeypatch.setenv("WEBSITE_SITE_NAME", "calibration-review-test")


def test_dedicated_postgres_review_guard(review):
    assert prototype.validate_mode() is None


@pytest.mark.parametrize("field,value", [
    ("database_url", "sqlite:///:memory:"),
    ("database_url", "postgresql://caladmin:secret@test.postgres.database.azure.com/calibration_review_test?sslmode=verify-full"),
    ("database_url", "postgresql://calibration_review_test_app:secret@test.postgres.database.azure.com/calibration?sslmode=verify-full"),
    ("database_url", "postgresql://calibration_review_test_app:secret@test.postgres.database.azure.com/calibration_review_test?sslmode=require"),
    ("database_url", "postgresql://calibration_review_test_app:secret@test.postgres.database.azure.com/calibration_review_test?sslmode=verify-full&options=-csearch_path%3Dpublic"),
    ("review_database_host", "different.postgres.database.azure.com"),
    ("review_database_name", "calibration"),
    ("review_site_name", "calibration-pilot-ripcam21"),
    ("deployment_profile", "company_azure"),
    ("seed_demo_data", True),
])
def test_review_cannot_target_other_databases_or_profiles(review, monkeypatch, field, value):
    monkeypatch.setattr(settings, field, value)
    with pytest.raises(RuntimeError, match="dedicated site, database, role and verified TLS"):
        prototype.validate_mode()


def test_review_requires_hosted_identity_and_no_employer_configuration(review, monkeypatch):
    monkeypatch.delenv("WEBSITE_SITE_NAME")
    with pytest.raises(RuntimeError, match="dedicated site"):
        prototype.validate_mode()
    monkeypatch.setenv("WEBSITE_SITE_NAME", "calibration-review-test")
    monkeypatch.setattr(settings, "entra_tenant_id", "employer")
    with pytest.raises(RuntimeError, match="employer identity"):
        prototype.validate_mode()


def test_review_runner_refuses_company_settings_and_preserves_database(monkeypatch):
    path = Path(__file__).resolve().parents[2] / "scripts/run_review_azure.py"
    spec = importlib.util.spec_from_file_location("review_runner", path)
    runner = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(runner)
    monkeypatch.delenv("WEBSITE_SITE_NAME", raising=False)
    with pytest.raises(RuntimeError, match="only in Azure"):
        runner.configure()
    monkeypatch.setenv("WEBSITE_SITE_NAME", "calibration-review-test")
    monkeypatch.setenv("DEPLOYMENT_PROFILE", "company_azure")
    with pytest.raises(RuntimeError, match="company profile"):
        runner.configure()
    monkeypatch.setenv("DEPLOYMENT_PROFILE", "development")
    for name in ("ENTRA_TENANT_ID", "ENTRA_AUDIENCE", "ENTRA_SPA_CLIENT_ID", "ENTRA_API_SCOPE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("ENTRA_TENANT_ID", "employer")
    with pytest.raises(RuntimeError, match="employer identity"):
        runner.configure()
    monkeypatch.delenv("ENTRA_TENANT_ID")
    for name, value in dict(DATABASE_URL="unchanged-test-url", REVIEW_DATABASE_NAME="calibration_review_test",
                            REVIEW_DATABASE_HOST="test.postgres.database.azure.com",
                            REVIEW_SITE_NAME="calibration-review-test").items():
        monkeypatch.setenv(name, value)
    # Record all variables the entrypoint writes so the fixture restores them.
    for name in ("PROTOTYPE_MODE", "PROTOTYPE_HOSTING", "SEED_DEMO_DATA"):
        monkeypatch.setenv(name, "before")
    runner.configure()
    import os
    assert os.environ["DATABASE_URL"] == "unchanged-test-url"
    assert os.environ["PROTOTYPE_HOSTING"] == "azure_postgres"
