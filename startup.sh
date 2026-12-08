#!/usr/bin/env bash
# Azure App Service Linux startup command.
set -euo pipefail
cd "$(dirname "$0")"
export PYTHONPATH="$(pwd)/backend${PYTHONPATH:+:$PYTHONPATH}"
# Dependencies built by the deployment pipeline ship in python_packages/.
if [ -d "$(pwd)/python_packages" ]; then
  export PYTHONPATH="$(pwd)/python_packages:$PYTHONPATH"
fi
# STARTUP_SCHEMA=verify: migrations ran elsewhere (deployment pipeline); refuse to start on a stale schema.
if [ "${STARTUP_SCHEMA:-upgrade}" = "verify" ]; then
  python -m app.schema_check
else
  python -m alembic -c backend/alembic.ini upgrade head
fi
exec python -m uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --no-access-log
