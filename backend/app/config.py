from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

_BACKEND_DIR = Path(__file__).resolve().parent.parent
_REPO_ROOT = _BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(_REPO_ROOT / ".env", _BACKEND_DIR / ".env"),
        extra="ignore",
        hide_input_in_errors=True,
    )

    deployment_profile: Literal["development", "company_azure"] = "development"
    database_url: str = ""
    # How the PostgreSQL password is supplied. Entra modes put a short-lived access token in
    # the password at connect time; the URL then carries the database role name and no password.
    database_auth: Literal["password", "entra_managed_identity", "entra_azure_cli"] = "password"
    # Client ID of the user-assigned managed identity used for entra_managed_identity.
    database_entra_client_id: str = ""
    # Entra API access tokens, never browser-supplied identity headers.
    entra_tenant_id: str = ""
    entra_audience: str = ""
    entra_spa_client_id: str = ""
    entra_api_scope: str = ""
    # Browser idle sign-out for shared meeting-room screens; sent to the SPA via /api/auth/config.
    idle_timeout_minutes: int = Field(default=30, ge=2, le=480)
    seed_demo_data: bool = False
    prototype_mode: bool = False
    # Automatic default manager access (off until HR/security sign-off). When on, an active Workforce
    # employee whose Entra identity an administrator has imported gets a manager account on sign-in,
    # scoped to their reporting descendants. Revoked accounts are never reactivated.
    default_manager_access: bool = False
    prototype_hosting: Literal["local", "azure", "azure_postgres"] = "local"
    # Explicit isolation boundaries for the fictional Azure PostgreSQL review site.
    review_database_name: str = ""
    review_database_host: str = ""
    review_site_name: str = ""
    # Local Vite for CalibrationApp uses :5180 (not Chartzee's :5173).
    cors_origins: str = "http://localhost:5180,http://127.0.0.1:5180"

    @model_validator(mode="after")
    def entra_database_requirements(self):
        if self.database_auth == "password":
            return self
        try:
            url = make_url(self.sqlalchemy_url)
        except (ArgumentError, ValueError, RuntimeError):
            raise ValueError("Entra database sign-in requires a valid PostgreSQL DATABASE_URL") from None
        if not url.drivername.startswith("postgresql"):
            raise ValueError("Entra database sign-in requires PostgreSQL")
        if not url.username or url.password is not None:
            raise ValueError("Entra database sign-in requires the database role as the URL user and no password")
        if self.database_auth == "entra_managed_identity":
            try:
                UUID(self.database_entra_client_id)
            except (ValueError, TypeError, AttributeError):
                raise ValueError("Entra managed identity database sign-in requires DATABASE_ENTRA_CLIENT_ID") from None
        return self

    @model_validator(mode="after")
    def company_azure_requirements(self):
        if self.deployment_profile != "company_azure":
            return self
        if self.database_auth == "entra_azure_cli":
            raise ValueError("Company Azure uses managed identity or password database sign-in, not the Azure CLI")
        if self.prototype_mode or self.seed_demo_data:
            raise ValueError("Company Azure requires PROTOTYPE_MODE=false and SEED_DEMO_DATA=false")
        if not self.database_url.strip():
            raise ValueError("Company Azure requires a PostgreSQL DATABASE_URL")
        try:
            url = make_url(self.sqlalchemy_url)
        except (ArgumentError, ValueError):
            raise ValueError("Company Azure requires a valid PostgreSQL DATABASE_URL") from None
        if url.drivername != "postgresql+psycopg2" or not url.host or not url.database:
            raise ValueError("Company Azure requires a PostgreSQL server and database using psycopg2")
        if url.query.get("sslmode") != "verify-full":
            raise ValueError("Company Azure requires PostgreSQL TLS with sslmode=verify-full")
        try:
            for value in (self.entra_tenant_id, self.entra_audience, self.entra_spa_client_id):
                UUID(value)
        except (ValueError, TypeError, AttributeError):
            raise ValueError("Company Azure requires valid ENTRA_TENANT_ID, ENTRA_AUDIENCE and ENTRA_SPA_CLIENT_ID UUIDs") from None
        scope = urlsplit(self.entra_api_scope)
        if (scope.scheme not in {"api", "https"} or not scope.netloc or scope.query or scope.fragment
                or not self.entra_api_scope.endswith("/access_as_user")
                or any(c.isspace() for c in self.entra_api_scope)):
            raise ValueError("Company Azure requires the full ENTRA_API_SCOPE ending in /access_as_user")
        if not self.origin_list:
            raise ValueError("Company Azure requires explicit HTTPS CORS_ORIGINS")
        for origin in self.origin_list:
            try:
                parsed = urlsplit(origin)
                valid = (parsed.scheme == "https" and parsed.hostname and "*" not in origin
                         and parsed.username is None and not parsed.path and not parsed.query
                         and not parsed.fragment and parsed.port in (None, 443))
            except ValueError:
                valid = False
            if not valid:
                raise ValueError("Company Azure requires explicit HTTPS CORS origins without paths or wildcards")
        return self

    @property
    def sqlalchemy_url(self) -> str:
        url = self.database_url.strip()
        if not url:
            raise RuntimeError(
                "DATABASE_URL is not set. Copy .env.example to .env (or run "
                "scripts/set-azure-db.ps1) and point it at Azure Postgres. "
                "Do not paste the password into chat."
            )
        if url.startswith("postgres://"):
            return "postgresql+psycopg2://" + url[len("postgres://") :]
        if url.startswith("postgresql://") and "+psycopg2" not in url:
            return "postgresql+psycopg2://" + url[len("postgresql://") :]
        return url

    @property
    def origin_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]


settings = Settings()
