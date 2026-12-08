"""Entra token database sign-in: the token is the connection password, fetched per connection."""
from types import SimpleNamespace

from azure.identity import AzureCliCredential, ManagedIdentityCredential
import pytest
from sqlalchemy import event

from app.config import Settings
from app.database import ENTRA_DATABASE_SCOPE, create_database_engine, database_credential

URL = "postgresql+psycopg2://id-app-example@db.postgres.database.azure.com:5432/calibration?sslmode=verify-full"


class FakeCredential:
    def __init__(self):
        self.scopes: list[tuple[str, ...]] = []

    def get_token(self, *scopes: str):
        self.scopes.append(scopes)
        return SimpleNamespace(token=f"token-{len(self.scopes)}")


class StopConnect(Exception):
    pass


def captured_connect_parameters(engine, attempts=1):
    seen = []

    @event.listens_for(engine, "do_connect")
    def capture(_dialect, _record, _cargs, cparams):
        seen.append(dict(cparams))
        raise StopConnect()  # never open a real network connection

    for _ in range(attempts):
        with pytest.raises(StopConnect):
            engine.connect()
    return seen


def entra_settings(**overrides):
    values = {"database_url": URL, "database_auth": "entra_managed_identity",
              "database_entra_client_id": "44444444-4444-4444-8444-444444444444", **overrides}
    return Settings(_env_file=None, **values)


def test_each_new_connection_uses_a_fresh_entra_token_as_password():
    credential = FakeCredential()
    engine = create_database_engine(entra_settings(), credential)
    seen = captured_connect_parameters(engine, attempts=2)
    assert [params["password"] for params in seen] == ["token-1", "token-2"]
    assert [params["user"] for params in seen] == ["id-app-example", "id-app-example"]
    assert credential.scopes == [(ENTRA_DATABASE_SCOPE,), (ENTRA_DATABASE_SCOPE,)]


def test_entra_tokens_never_appear_in_the_engine_url():
    engine = create_database_engine(entra_settings(), FakeCredential())
    captured_connect_parameters(engine)
    assert "token-" not in str(engine.url)
    assert "token-" not in engine.url.render_as_string(hide_password=False)


def test_password_sign_in_requests_no_token():
    settings = Settings(_env_file=None, database_url="sqlite:///:memory:")
    assert database_credential(settings) is None
    engine = create_database_engine(settings)
    with engine.connect():
        pass


def test_credential_matches_the_configured_sign_in_mode():
    assert isinstance(database_credential(entra_settings()), ManagedIdentityCredential)
    cli = Settings(_env_file=None, database_url=URL, database_auth="entra_azure_cli")
    assert isinstance(database_credential(cli), AzureCliCredential)
