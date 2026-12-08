"""Run the isolated synthetic pilot after installing dependencies and building the UI."""
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"


def main():
    if os.environ.get("WEBSITE_SITE_NAME"):
        raise SystemExit("This synthetic prototype is local-only; do not deploy it to Azure App Service.")
    (BACKEND / "data").mkdir(exist_ok=True)
    if not (ROOT / "frontend" / "dist" / "index.html").is_file():
        raise SystemExit("Build the frontend first: cd frontend && npm run build")
    # Environment values take precedence over any corporate settings in .env files.
    os.environ.update(DATABASE_URL=f"sqlite:///{BACKEND / 'data' / 'prototype.sqlite'}",
                      PROTOTYPE_MODE="true", PROTOTYPE_HOSTING="local", SEED_DEMO_DATA="false",
                      ENTRA_TENANT_ID="", ENTRA_AUDIENCE="", ENTRA_SPA_CLIENT_ID="", ENTRA_API_SCOPE="")
    sys.path.insert(0, str(BACKEND))
    from app.prototype import validate_mode
    validate_mode()
    from alembic import command
    from alembic.config import Config
    command.upgrade(Config(str(BACKEND / "alembic.ini")), "head")
    import uvicorn
    print("Synthetic pilot: http://127.0.0.1:8011 (local to the machine running this command)", flush=True)
    uvicorn.run("app.main:app", host="127.0.0.1", port=8011)


if __name__ == "__main__":
    main()
