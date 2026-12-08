import json
import logging

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.auth import verify_access_token
from app.logging_config import JsonFormatter
from app.main import create_app
from test_auth import SPA_CLIENT, token_factory  # noqa: F401  (fixture reused)


@pytest.fixture
def logs(caplog):
    # The app logger does not propagate (no duplicate lines in production), so attach caplog directly.
    logger = logging.getLogger("calibration")
    logger.addHandler(caplog.handler)
    caplog.set_level(logging.INFO, logger="calibration")
    yield caplog
    logger.removeHandler(caplog.handler)


def lines(caplog):
    """Render records exactly as production does (JSON lines), including structured fields."""
    return [json.loads(JsonFormatter().format(r)) for r in caplog.records if r.name.startswith("calibration")]


def test_401_is_logged_without_the_token(logs):
    secret = "header.payload.SECRET-TOKEN-VALUE"
    response = TestClient(create_app()).get("/api/employees/EMP-SECRET-1", headers={"Authorization": f"Bearer {secret}"})
    assert response.status_code in (401, 503)  # 503 if sign-in is unconfigured in this environment
    entries = lines(logs)
    assert any(e["event"] == "auth_denied" and e["level"] == "WARNING" for e in entries)
    everything = json.dumps(entries) + logs.text
    assert "SECRET-TOKEN-VALUE" not in everything
    assert "EMP-SECRET-1" not in everything  # route template is logged, not the raw path
    request = next(e for e in entries if e["event"] == "request")
    assert request["route"] == "/api/employees/{employee_id}"
    assert request["status"] == response.status_code and "duration_ms" in request


def test_missing_token_is_logged_and_request_id_returned(logs):
    response = TestClient(create_app()).get("/api/health")
    assert response.status_code == 401 and response.headers["x-request-id"]
    entries = lines(logs)
    denied = next(e for e in entries if e["event"] == "auth_denied")
    assert denied["reason"] == "missing_token"
    assert {e["request_id"] for e in entries} == {response.headers["x-request-id"]}


def test_wrong_azp_logs_reason_and_hashed_oid_only(logs, token_factory):  # noqa: F811
    make, _ = token_factory
    token = make(azp="44444444-4444-4444-8444-444444444444")
    with pytest.raises(HTTPException):
        verify_access_token(token)
    denied = next(e for e in lines(logs) if e["event"] == "auth_denied")
    assert denied["reason"] == "wrong_azp" and denied["status"] == 401
    everything = json.dumps(lines(logs))
    assert token not in everything
    assert "87654321-1234-1234-1234-123456789012" not in everything  # raw oid
    assert len(denied["oid_hash"]) == 12


def test_unhandled_exception_logged_with_stack(logs):
    app = create_app()

    @app.get("/boom")
    def boom():
        raise RuntimeError("kaboom")

    response = TestClient(app, raise_server_exceptions=False).get("/boom")
    assert response.status_code == 500
    error = next(e for e in lines(logs) if e["event"] == "unhandled_exception")
    assert error["level"] == "ERROR" and "RuntimeError" in error["stack"] and error["route"] == "/boom"
