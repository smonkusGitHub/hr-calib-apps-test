"""Disposable loopback-only Playwright fixture; never use a working app database."""
import os
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def main():
    if os.environ.get("WEBSITE_SITE_NAME"):
        raise SystemExit("Browser tests cannot run inside Azure App Service")
    if not (ROOT / "frontend/dist/index.html").is_file():
        raise SystemExit("Build frontend/dist before running browser tests")
    with tempfile.TemporaryDirectory(prefix="calibration-e2e-") as directory:
        db_path = Path(directory) / "prototype.sqlite"
        os.environ.update(DATABASE_URL=f"sqlite:///{db_path}", DEPLOYMENT_PROFILE="development",
            PROTOTYPE_MODE="true", PROTOTYPE_HOSTING="local", SEED_DEMO_DATA="false",
            ENTRA_TENANT_ID="", ENTRA_AUDIENCE="", ENTRA_SPA_CLIENT_ID="", ENTRA_API_SCOPE="",
            CORS_ORIGINS="http://127.0.0.1:8022")
        sys.path.insert(0, str(ROOT / "backend"))
        # Override only in this test process. Production validation remains unchanged.
        from app import prototype
        prototype.PROTOTYPE_DB = db_path
        prototype.validate_mode()
        from alembic import command
        from alembic.config import Config
        command.upgrade(Config(str(ROOT / "backend/alembic.ini")), "head")
        from app.main import create_app
        from app.database import engine
        import uvicorn
        app = create_app()

        @app.get("/__e2e__/ready", include_in_schema=False)
        def ready():
            return {"fixture": "disposable-fictional-v1"}

        try:
            uvicorn.run(app, host="127.0.0.1", port=8022)
        finally:
            engine.dispose()


if __name__ == "__main__":
    main()
