from typing import Any, Protocol

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import StaticPool

from .config import Settings, settings

# Entra resource for Azure Database for PostgreSQL access tokens.
ENTRA_DATABASE_SCOPE = "https://ossrdbms-aad.database.windows.net/.default"


class _AccessToken(Protocol):
    token: str


class TokenCredential(Protocol):
    def get_token(self, *scopes: str) -> _AccessToken: ...


def database_credential(config: Settings) -> TokenCredential | None:
    """Return the Entra credential for database sign-in, or None for password sign-in."""
    if config.database_auth == "entra_managed_identity":
        from azure.identity import ManagedIdentityCredential
        return ManagedIdentityCredential(client_id=config.database_entra_client_id)
    if config.database_auth == "entra_azure_cli":
        # Used by the deployment pipeline after azure/login, to run migrations as the deploy identity.
        from azure.identity import AzureCliCredential
        return AzureCliCredential()
    return None


def use_entra_token(engine: Engine, credential: TokenCredential) -> None:
    """Supply a fresh Entra access token as the password for each new connection."""
    @event.listens_for(engine, "do_connect")
    def _provide_token(_dialect: Any, _record: Any, _cargs: Any, cparams: dict[str, Any]) -> None:
        cparams["password"] = credential.get_token(ENTRA_DATABASE_SCOPE).token


def create_database_engine(config: Settings = settings, credential: TokenCredential | None = None) -> Engine:
    url = config.sqlalchemy_url
    kwargs: dict = {"future": True, "hide_parameters": True}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
        if ":memory:" in url:
            kwargs["poolclass"] = StaticPool
    credential = credential or database_credential(config)
    if credential is not None:
        kwargs["pool_pre_ping"] = True
    engine = create_engine(url, **kwargs)
    if credential is not None:
        use_entra_token(engine, credential)
    return engine


engine = create_database_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
