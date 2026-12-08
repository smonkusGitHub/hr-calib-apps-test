"""Fictional-data review site backed by a separate Azure PostgreSQL database.

This entrypoint never substitutes a local database or employer identity settings.
The guard runs before migrations or seeding. Do not use it for CPA deployment.
"""
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


def configure():
    if not os.environ.get("WEBSITE_SITE_NAME"):
        raise RuntimeError("Run the PostgreSQL review entrypoint only in Azure App Service")
    if os.environ.get("DEPLOYMENT_PROFILE", "development") != "development":
        raise RuntimeError("The review entrypoint cannot run in the company profile")
    if any(os.environ.get(name) for name in
           ("ENTRA_TENANT_ID", "ENTRA_AUDIENCE", "ENTRA_SPA_CLIENT_ID", "ENTRA_API_SCOPE")):
        raise RuntimeError("The review entrypoint cannot use employer identity configuration")
    required = ("DATABASE_URL", "REVIEW_DATABASE_NAME", "REVIEW_DATABASE_HOST", "REVIEW_SITE_NAME")
    if any(not os.environ.get(name) for name in required):
        raise RuntimeError("Configure the separate PostgreSQL review database and site first")
    os.environ.update(DEPLOYMENT_PROFILE="development", PROTOTYPE_MODE="true",
                      PROTOTYPE_HOSTING="azure_postgres", SEED_DEMO_DATA="false")


def main():
    configure()
    sys.path.insert(0, str(ROOT / "backend"))
    from app.prototype import validate_mode
    validate_mode()
    from alembic import command
    from alembic.config import Config
    command.upgrade(Config(str(ROOT / "backend/alembic.ini")), "head")
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=int(os.environ.get("PORT", "8000")), workers=1,
                access_log=False)  # raw paths/IPs stay out of logs; app logging covers requests


if __name__ == "__main__":
    main()
