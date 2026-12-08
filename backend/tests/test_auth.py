from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException
import jwt
import pytest

from app.auth import verify_access_token
from app.config import settings

TENANT = "12345678-1234-1234-1234-123456789012"
SPA_CLIENT = "33333333-3333-4333-8333-333333333333"


@pytest.fixture
def token_factory(monkeypatch):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setattr(settings, "entra_tenant_id", TENANT)
    monkeypatch.setattr(settings, "entra_audience", "calibration-api")
    monkeypatch.setattr(settings, "entra_spa_client_id", SPA_CLIENT)
    monkeypatch.setattr("app.auth.signing_keys", lambda _: SimpleNamespace(
        get_signing_key_from_jwt=lambda _: SimpleNamespace(key=key.public_key())))
    def make(**overrides):
        now = datetime.now(timezone.utc)
        claims = {"aud": "calibration-api", "iss": f"https://login.microsoftonline.com/{TENANT}/v2.0",
                  "tid": TENANT, "oid": "87654321-1234-1234-1234-123456789012", "scp": "access_as_user",
                  "azp": SPA_CLIENT, "iat": now, "nbf": now, "exp": now + timedelta(minutes=5)}
        claims.update(overrides)
        return jwt.encode(claims, key, algorithm="RS256")
    def make_without(*names):
        now = datetime.now(timezone.utc)
        claims = {"aud": "calibration-api", "iss": f"https://login.microsoftonline.com/{TENANT}/v2.0",
                  "tid": TENANT, "oid": "87654321-1234-1234-1234-123456789012", "scp": "access_as_user",
                  "azp": SPA_CLIENT, "iat": now, "nbf": now, "exp": now + timedelta(minutes=5)}
        for name in names:
            claims.pop(name)
        return jwt.encode(claims, key, algorithm="RS256")
    make.without = make_without
    return make, key


def test_valid_signed_user_token(token_factory):
    make, _ = token_factory
    assert verify_access_token(make())["tid"] == TENANT


@pytest.mark.parametrize("overrides", [
    {"aud": "https://graph.microsoft.com"}, {"iss": "https://attacker.invalid"},
    {"tid": "87654321-1234-1234-1234-123456789012"}, {"scp": "User.Read"},
    {"azp": "44444444-4444-4444-8444-444444444444"}, {"azp": "not-a-guid"}, {"azp": ""},
    {"exp": 1}, {"nbf": 9999999999}, {"oid": "not-an-object-id"},
])
def test_reject_invalid_claims(token_factory, overrides):
    make, _ = token_factory
    with pytest.raises(HTTPException) as failure:
        verify_access_token(make(**overrides))
    assert failure.value.status_code == 401


def test_reject_missing_azp(token_factory):
    make, _ = token_factory
    with pytest.raises(HTTPException) as failure:
        verify_access_token(make.without("azp"))
    assert failure.value.status_code == 401


def test_azp_case_is_normalised(token_factory):
    make, _ = token_factory
    assert verify_access_token(make(azp=SPA_CLIENT.upper()))["azp"]


def test_reject_unsigned_and_wrong_signature(token_factory):
    make, _ = token_factory
    for token in [jwt.encode({"tid": TENANT}, key="", algorithm="none"),
                  jwt.encode({"tid": TENANT}, "attacker", algorithm="HS256"),
                  make()[:-12] + "invalidtoken"]:
        with pytest.raises(HTTPException) as failure:
            verify_access_token(token)
        assert failure.value.status_code == 401


def test_missing_configuration_fails_closed(monkeypatch):
    monkeypatch.setattr(settings, "entra_tenant_id", "")
    with pytest.raises(HTTPException) as failure:
        verify_access_token("any")
    assert failure.value.status_code == 503
