# CLAUDE.md

@AGENTS.md

## Project

CalibrationApp is CPA Australia's HR performance-calibration application. Reviewers examine PDP evidence, moderate ratings, compare years and explore team distributions. **The data is sensitive employee performance information.** Treat every change as security-relevant.

Start with [README.md](README.md), then [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [AZURE_COMPANY_DEPLOYMENT.md](AZURE_COMPANY_DEPLOYMENT.md).

## Session start

- Read [docs/PROJECT_STATE.md](docs/PROJECT_STATE.md) at the start of every session and after every compaction.
- Before making changes, confirm the actual branch, `git status` and the relevant source.
- Flag any contradiction between the reference, the code and the requested task.
- Update the reference after completed work or a significant decision. Replace outdated state; don't append history.
- Never resume outstanding work automatically. Wait for a current, specific request.

## Stack

Monorepo: Python FastAPI backend, React TypeScript frontend, PostgreSQL.

- Backend: Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0 (currently synchronous), Alembic, PyJWT, openpyxl (`backend/app/`)
- Frontend: React 18, TypeScript, Vite, MSAL (`frontend/src/`)
- Database: PostgreSQL in company mode; SQLite only for local demo and tests
- Auth: Microsoft Entra ID access tokens validated by the API (`backend/app/auth.py`)
- Hosting: Azure App Service (Linux); FastAPI serves the built SPA and API from one HTTPS origin
- Node 24 LTS for builds
- Testing: pytest (backend), Vitest + jsdom (frontend), Playwright + Gherkin scenarios (E2E/BDD)
- Planned tooling (not yet configured): Ruff (lint, format, imports), ESLint flat config + Prettier

## Architecture preferences

- Routes stay thin; business logic belongs in service modules (for example `import_service.py`, `movement.py`), not in routers.
- Database sessions come from the `get_db` FastAPI dependency. No long-lived global sessions.
- Request and response models are Pydantic (`schemas.py`). Do not return raw SQLAlchemy models from endpoints.
- Always use parameterised queries. No string-formatted SQL with user input.
- The backend is synchronous today. Keep new code consistent with it, and never call blocking I/O inside an `async def` route (use plain `def` routes, which FastAPI runs in a threadpool). Do not convert to async as a side effect of other work; raise it as a separate change.
- Frontend: typed props and API data; avoid broad `any`.
- Secrets and configuration come from environment settings (`config.py`), never hardcoded.
- Data integrity, input validation and permission boundaries are the highest priorities.

## Commands

Run from the repo root unless noted.

```bash
# Backend
python -m pip install -r backend/requirements-dev.txt       # runtime + test tools (pytest); production uses requirements.txt only
python -m pytest backend/tests -q
alembic -c backend/alembic.ini upgrade head                # PYTHONPATH=backend

# Frontend (from frontend/)
npm ci
npm test                  # vitest
npm run build             # tsc -b && vite build
npm run test:acceptance   # validates Gherkin scenarios
npm run test:e2e          # Playwright against disposable fictional data

# Package for Azure
python scripts/package-company-azure.py --output /tmp/calibration-company.zip

# Planned, once configured: ruff check . / ruff format . / eslint . / prettier --write .
```

CI is `.github/workflows/ci.yml` (tests, build, package, database scripts on PostgreSQL, browser tests, Gitleaks). `.github/workflows/deploy-production.yml` runs only when started by hand. It deploys to `app-web-hr-calib-prod-ae-01` after CI passes, the database administrator approves `production-database` (manual upgrade, see `database/README.md`), and `production` is approved (see AZURE_COMPANY_DEPLOYMENT.md).

## Testing requirements

For every feature, bug fix or API change:

1. **Write tests as part of the work.**
   - Backend: pytest for new or changed endpoints, services and data logic. Cover success, validation errors, and permission and authorisation cases.
   - Frontend: Vitest and Testing Library for new or changed components, hooks and data logic. Test user-visible behaviour.
   - E2E/BDD: extend the existing Gherkin scenarios (`tests/acceptance/`) and Playwright specs (`frontend/e2e/`). Keep scenario IDs; regenerate the register with `npm run test:acceptance -- --write`. Prefer role-based selectors or `data-testid`. Never use fixed `waitForTimeout` or sleeps.
2. **Run the relevant tests and report the results.** State the commands you ran and whether they passed. Run the affected tests first, then the full suite if practical. Do not claim success without running them.
3. **Do not weaken tests.** Never delete or loosen assertions to get a pass. If a test fails because of a real bug, fix the code or report the conflict. Keep tests independent and reset state between them.
4. **Prioritise risk areas:** access scoping (who can see which employees), import validation, calibration and movement calculations, multi-user session edits and revisions, and chart or report output.

Tests live in `backend/tests/`, `frontend/src/**/*.test.{ts,tsx}`, `frontend/e2e/` and `tests/acceptance/`. Use only invented data (`example.invalid` emails).

## Hard rules

- Never commit supplied extracts, workbooks, CSV/XLSX files, databases, credentials or private recovery files. Tests use invented records with `example.invalid` emails.
- Source identity and role columns from imports never grant application permissions. Access comes only from administrator-issued invitations and proxy (team) grants (`backend/app/access.py`, `routers/access.py`), with one approved exception: when `DEFAULT_MANAGER_ACCESS` is on (off by default), an active Workforce employee whose Entra identity an administrator imported gets a default manager account scoped to their reporting descendants (`backend/app/default_access.py`). It never reactivates a deactivated account, never overrides an explicit account, and is re-checked on every request. Do not widen it.
- Do not weaken company-mode checks in `backend/app/config.py` (HTTPS CORS, `sslmode=verify-full`, prototype/seed off).
- Prototype and simulated-login code must stay unreachable in company mode.
- Never log employee names, ratings, comments, tokens or connection strings.
- Schema changes need an Alembic migration in `backend/migrations/versions/`, a test, and its regenerated production SQL script (`python scripts/generate-database-scripts.py`, committed to `database/upgrades/`). Production upgrades are applied by hand; write migrations that work as plain SQL.
- Use parameterised SQLAlchemy queries; no string-built SQL.
- Sanitise any rich text rendered as HTML (see `frontend/src/richText.ts`).
- Keep uploads bounded (size, cell length, safe XML parsing with defusedxml).

## Conventions

- Follow PEP 8 and add type hints to new Python code; prefer small, single-purpose functions.
- Follow TypeScript strict mode; avoid `as` casts and `any`; keep components small.
- Add or update tests with every behaviour change: pytest for backend, vitest for components, Gherkin plus Playwright for user journeys (`tests/acceptance/`).
- Keep changes surgical; do not mix formatting-only changes with behaviour changes.
- Update docs that describe what you change.

## What to avoid

- Raw SQL string concatenation
- Returning database models directly from API routes
- Protected endpoints without `require_user` or `require_admin`
- PII, secrets, tokens or full request bodies in logs
- Blocking calls inside `async def` routes
- Unnecessary `any` in TypeScript
- Fixed sleeps in Playwright tests
- Weakening or deleting tests to force a pass

## Known state

- The code was imported from a contractor repository and has not yet had a full human review. Known gaps: no security-headers middleware, no rate limiting, no Python lint/type tooling, no deployment slot (deployments restart production).
- Do not treat existing code as automatically correct, especially the access-scoping logic.
