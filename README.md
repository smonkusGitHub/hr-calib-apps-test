# CalibrationApp

CPA Australia's performance calibration application: review PDP evidence, moderate ratings, compare years and explore team distributions.

## Handover

- [Architecture and access](docs/ARCHITECTURE.md) - components, API/data flow, employee scope and session redaction.
- [Workforce field mapping](docs/WORKFORCE_FIELDS.md) - where each Workforce extract column is stored, what the browser receives, privacy exclusions and identity mappings.
- [Deployment](AZURE_COMPANY_DEPLOYMENT.md) - runtime requirements, environment settings and startup.
- [Acceptance tests](tests/acceptance/README.md) - user scenarios, fictional fixtures and browser automation.

## Source

| Path | Purpose |
| --- | --- |
| `frontend/src/` | React/TypeScript interface |
| `backend/app/` | FastAPI endpoints, access policy, imports and calculations |
| `backend/migrations/` | PostgreSQL schema migrations |
| `database/` | Generated SQL upgrade scripts that a database administrator applies to production by hand |
| `backend/tests/`, `frontend/src/**/*.test.*` | Automated API and component tests |
| `frontend/e2e/`, `tests/acceptance/` | Playwright tests and Gherkin acceptance scenarios |

Python 3.12, Node 24 LTS and PostgreSQL are the company runtime/build requirements. The backend serves the built frontend and API from the same HTTPS origin. Dependencies are declared in `backend/requirements.txt` and `frontend/package.json` / `package-lock.json`.

No supplied Workforce or PDP extracts or employee datasets are distributed in this repository. Automated tests generate invented records with example.invalid email addresses. Company mode uses Microsoft Entra sign-in; local test/demo runners use separate simulated accounts and SQLite. CI validates and packages the application; a separate, approval-gated workflow deploys it to production (see AZURE_COMPANY_DEPLOYMENT.md). Configuration examples contain placeholders, and runtime credentials and local uploads/databases are excluded from Git.
