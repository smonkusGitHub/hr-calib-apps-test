import importlib.util
import io
import json
from pathlib import Path
from urllib.error import HTTPError

import pytest

_spec = importlib.util.spec_from_file_location("company_verification", Path(__file__).resolve().parents[2] / "scripts/verify-company-azure.py")
_module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_module)


def run_check(monkeypatch, *, database="postgres", token=True, authenticated_only=True, simulated=False):
    monkeypatch.setattr("sys.argv", ["verify-company-azure.py", "--url", "https://calibration.example.org"])
    if token:
        monkeypatch.setenv("CALIBRATION_ACCESS_TOKEN", "private-test-token")
    else:
        monkeypatch.delenv("CALIBRATION_ACCESS_TOKEN", raising=False)
    requests = []

    class Opener:
        def open(self, request, timeout):
            requests.append(request)
            path = request.full_url.removeprefix("https://calibration.example.org")
            if path == "/api/employees":
                if authenticated_only:
                    raise HTTPError(request.full_url, 401, "Unauthorized", {}, None)
                return io.BytesIO(b"[]")
            bodies = {"/healthz": {"status": "ok"},
                      "/api/auth/config": {"mode": "synthetic_prototype"} if simulated else
                          {"tenant_id": "tenant", "client_id": "client", "scope": "scope"},
                      "/api/health": {"status": "ok", "database": database}}
            return io.BytesIO(b"<html><script src='/assets/app.js'></script></html>" if path == "/" else json.dumps(bodies[path]).encode())

    monkeypatch.setattr(_module, "build_opener", lambda *args: Opener())
    _module.main()
    return requests


def test_deployed_checker_requires_postgres_and_sends_token_only_to_authenticated_check(monkeypatch, capsys):
    requests = run_check(monkeypatch)
    authenticated = [r for r in requests if r.has_header("Authorization")]
    assert len(authenticated) == 1 and authenticated[0].full_url.endswith("/api/health")
    output = capsys.readouterr()
    assert "Deployment smoke checks passed" in output.out
    assert "private-test-token" not in output.out + output.err


@pytest.mark.parametrize("change, code, message", [
    ({"database": "sqlite"}, 1, "PostgreSQL check failed"),
    ({"token": False}, 2, "INCOMPLETE"),
    ({"authenticated_only": False}, 1, "unauthenticated request"),
    ({"simulated": True}, 1, "sign-in configuration is unavailable"),
])
def test_deployed_checker_does_not_pass_missing_or_incorrect_requirements(monkeypatch, capsys, change, code, message):
    with pytest.raises(SystemExit) as result:
        run_check(monkeypatch, **change)
    assert result.value.code == code
    output = capsys.readouterr()
    assert message in output.err
    assert "Deployment smoke checks passed" not in output.out
    assert "private-test-token" not in output.out + output.err


def test_deployed_checker_refuses_http_before_sending_requests(monkeypatch, capsys):
    monkeypatch.setattr("sys.argv", ["verify-company-azure.py", "--url", "http://calibration.example.org"])
    with pytest.raises(SystemExit) as result:
        _module.main()
    assert result.value.code == 2
    assert "HTTPS origin" in capsys.readouterr().err


def test_deployed_checker_does_not_follow_a_redirect_with_the_token():
    with pytest.raises(RuntimeError, match="redirect"):
        _module.NoRedirects().redirect_request(None, None, 302, "Found", {}, "https://other.example.org")
