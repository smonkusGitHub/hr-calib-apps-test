#!/usr/bin/env bash
# CPA App Service entrypoint: company profile, schema verified (pipeline migrates), then Uvicorn.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
export DEPLOYMENT_PROFILE=company_azure
# The pipeline migrates as the schema-owner identity; the app identity can't change the schema.
export STARTUP_SCHEMA=verify
exec bash "$ROOT/startup.sh"
