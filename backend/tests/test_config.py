from app.config import Settings
import pytest
from pydantic import ValidationError


def test_postgres_url_uses_psycopg2_driver(monkeypatch):
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql://caladmin:secret@calibration.postgres.database.azure.com:5432/calibration?sslmode=require",
    )
    url = Settings().sqlalchemy_url
    assert url.startswith("postgresql+psycopg2://")
    assert "sslmode=require" in url
    assert "sqlite" not in url


def company_settings(**overrides):
    values = dict(deployment_profile="company_azure",
        database_url="postgresql://app:secret@db.postgres.database.azure.com:5432/calibration?sslmode=verify-full",
        entra_tenant_id="11111111-1111-4111-8111-111111111111",
        entra_audience="22222222-2222-4222-8222-222222222222",
        entra_spa_client_id="33333333-3333-4333-8333-333333333333",
        entra_api_scope="api://22222222-2222-4222-8222-222222222222/access_as_user",
        cors_origins="https://calibration.example.org", prototype_mode=False, seed_demo_data=False)
    return Settings(_env_file=None, **{**values, **overrides})


def test_company_profile_accepts_postgres_and_complete_identity_settings():
    assert company_settings().sqlalchemy_url.startswith("postgresql+psycopg2://")


@pytest.mark.parametrize("changes, message", [
    ({"database_url": "sqlite:///:memory:"}, "PostgreSQL server"),
    ({"database_url": ""}, "PostgreSQL DATABASE_URL"),
    ({"database_url": "malformed"}, "valid PostgreSQL"),
    ({"database_url": "mysql://app:secret@db/calibration"}, "PostgreSQL server"),
    ({"database_url": "postgresql://app:secret@db/calibration?sslmode=require"}, "verify-full"),
    ({"prototype_mode": True}, "PROTOTYPE_MODE=false"),
    ({"seed_demo_data": True}, "SEED_DEMO_DATA=false"),
    ({"entra_tenant_id": ""}, "UUIDs"),
    ({"entra_audience": "not-an-id"}, "UUIDs"),
    ({"entra_spa_client_id": ""}, "UUIDs"),
    ({"entra_api_scope": "User.Read"}, "access_as_user"),
    ({"entra_api_scope": "not-a-full-scope/access_as_user"}, "access_as_user"),
    ({"cors_origins": ""}, "HTTPS CORS_ORIGINS"),
    ({"cors_origins": "*"}, "HTTPS CORS origins"),
    ({"cors_origins": "http://calibration.example.org"}, "HTTPS CORS origins"),
    ({"cors_origins": "https://calibration.example.org/path"}, "HTTPS CORS origins"),
    ({"cors_origins": "https://user@calibration.example.org"}, "HTTPS CORS origins"),
])
def test_company_profile_refuses_incomplete_or_demo_configuration(changes, message):
    with pytest.raises(ValidationError, match=message):
        company_settings(**changes)


def test_company_validation_does_not_print_database_credentials():
    with pytest.raises(ValidationError) as result:
        company_settings(database_url="postgresql://app:DO_NOT_PRINT_THIS@db/calibration?sslmode=disable")
    assert "DO_NOT_PRINT_THIS" not in str(result.value)
    assert "input_value" not in str(result.value)


ENTRA_APP_URL = ("postgresql+psycopg2://id-app-example@db.postgres.database.azure.com:5432/calibration"
                 "?sslmode=verify-full")
APP_IDENTITY = "44444444-4444-4444-8444-444444444444"


def test_company_profile_accepts_entra_managed_identity_database_sign_in():
    settings = company_settings(database_url=ENTRA_APP_URL, database_auth="entra_managed_identity",
                                database_entra_client_id=APP_IDENTITY)
    assert settings.database_auth == "entra_managed_identity"


@pytest.mark.parametrize("changes, message", [
    ({"database_url": "postgresql://id-app:secret@db.postgres.database.azure.com/calibration?sslmode=verify-full"},
     "no password"),
    ({"database_url": "postgresql://db.postgres.database.azure.com/calibration?sslmode=verify-full"}, "no password"),
    ({"database_url": "sqlite:///:memory:"}, "requires PostgreSQL"),
    ({"database_entra_client_id": ""}, "DATABASE_ENTRA_CLIENT_ID"),
    ({"database_entra_client_id": "id-app-example"}, "DATABASE_ENTRA_CLIENT_ID"),
])
def test_entra_database_sign_in_refuses_passwords_and_incomplete_identity(changes, message):
    values = {"database_url": ENTRA_APP_URL, "database_auth": "entra_managed_identity",
              "database_entra_client_id": APP_IDENTITY, **changes}
    with pytest.raises(ValidationError, match=message):
        company_settings(**values)


def test_company_profile_refuses_azure_cli_database_sign_in():
    with pytest.raises(ValidationError, match="not the Azure CLI"):
        company_settings(database_url=ENTRA_APP_URL, database_auth="entra_azure_cli")


def test_pipeline_migrations_may_use_azure_cli_sign_in_outside_company_profile():
    settings = Settings(_env_file=None, database_url=ENTRA_APP_URL, database_auth="entra_azure_cli")
    assert settings.database_auth == "entra_azure_cli"


def test_entra_validation_does_not_print_database_credentials():
    with pytest.raises(ValidationError) as result:
        company_settings(database_url=ENTRA_APP_URL.replace("id-app-example", "id-app:DO_NOT_PRINT_THIS"),
                         database_auth="entra_managed_identity", database_entra_client_id=APP_IDENTITY)
    assert "DO_NOT_PRINT_THIS" not in str(result.value)
