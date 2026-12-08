import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import create_app

EXPECTED = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
}


def build(monkeypatch, profile):
    monkeypatch.setattr(settings, "deployment_profile", profile)
    return TestClient(create_app())


@pytest.mark.parametrize("path", ["/healthz", "/api/health", "/", "/no-such-page"])
def test_security_headers_on_every_kind_of_response(monkeypatch, path):
    # Covers a public API route, an auth failure (401), the SPA index and a 404.
    response = build(monkeypatch, "development").get(path)
    for name, value in EXPECTED.items():
        assert response.headers[name] == value
    csp = response.headers["content-security-policy"]
    for directive in ("default-src 'self'", "script-src 'self'", "frame-ancestors 'none'", "object-src 'none'",
                      "base-uri 'self'", "connect-src 'self' https://login.microsoftonline.com",
                      "form-action 'self' https://login.microsoftonline.com"):
        assert directive in csp
    assert "unsafe-eval" not in csp and "script-src 'self' 'unsafe-inline'" not in csp


def test_hsts_only_in_company_profile(monkeypatch):
    assert "strict-transport-security" not in build(monkeypatch, "development").get("/healthz").headers
    response = build(monkeypatch, "company_azure").get("/healthz")
    assert response.headers["strict-transport-security"] == "max-age=31536000; includeSubDomains"


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_api_docs_hidden_in_company_mode_only(monkeypatch, path):
    assert build(monkeypatch, "company_azure").get(path).status_code == 404
    assert build(monkeypatch, "development").get(path).status_code == 200
