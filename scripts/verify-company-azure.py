"""Read-only checks against the deployed CPA HTTPS app.

Provide an API access token in CALIBRATION_ACCESS_TOKEN, never as a CLI argument.
This checks a deployed app; it does not create resources, upload data or sign in.
"""
import argparse
import json
import os
import ssl
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, HTTPSHandler, Request, build_opener


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, new_url):
        raise RuntimeError("Unexpected redirect; use the final app HTTPS origin")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True, help="CPA app HTTPS origin")
    args = parser.parse_args()
    base = args.url.rstrip("/")
    try:
        url = urlsplit(base)
        if (url.scheme != "https" or not url.hostname or url.username is not None
                or url.path or url.query or url.fragment):
            raise ValueError()
    except ValueError:
        parser.exit(2, "Supply the app's HTTPS origin without credentials, path or query.\n")
    opener = build_opener(NoRedirects(), HTTPSHandler(context=ssl.create_default_context()))

    def get(path, token=None):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        with opener.open(Request(base + path, headers=headers), timeout=30) as response:
            return response.read(5_000_000)

    def check(condition, message):
        if not condition:
            raise AssertionError(message)

    try:
        check(json.loads(get("/healthz")).get("status") == "ok", "Liveness check failed")
        print("PASS: deployed app responds over verified HTTPS")
        check(b"/assets/" in get("/"), "Built frontend is unavailable")
        print("PASS: built frontend is served")
        config = json.loads(get("/api/auth/config"))
        check(not config.get("mode") and all(config.get(k) for k in ("tenant_id", "client_id", "scope")), "Company sign-in configuration is unavailable")
        print("PASS: Microsoft sign-in configuration is present (simulated login is off)")
        try:
            get("/api/employees")
        except HTTPError as error:
            check(error.code in (401, 403), "Unexpected unauthenticated API response")
        else:
            raise AssertionError("Employee API accepted an unauthenticated request")
        print("PASS: unauthenticated employee access is denied")
        token = os.environ.get("CALIBRATION_ACCESS_TOKEN", "").strip()
        if not token:
            parser.exit(2, "INCOMPLETE: provide CALIBRATION_ACCESS_TOKEN securely to verify the authenticated PostgreSQL connection.\n")
        health = json.loads(get("/api/health", token))
        check(health.get("status") == "ok" and health.get("database") == "postgres", "Authenticated PostgreSQL check failed")
        print("PASS: authenticated app can query PostgreSQL")
        print("Deployment smoke checks passed. Complete the role, import and session checks in AZURE_COMPANY_DEPLOYMENT.md.")
    except (HTTPError, URLError, RuntimeError, ValueError, OSError):
        # Never print response bodies, request headers or tokens in diagnostics.
        parser.exit(1, "FAILED: HTTPS, response or connection check. Inspect CPA's restricted application logs.\n")
    except AssertionError as error:
        parser.exit(1, f"FAILED: {error}\n")


if __name__ == "__main__":
    main()
