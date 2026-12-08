# Code Review Guidelines

This file guides Claude Code Review (and local `/code-review` sessions) and human reviewers. This application handles sensitive HR performance data.

Focus on real issues. Once Ruff, ESLint and Prettier are enforced in CI, style, formatting and import order are handled by them; do not report them.

## Severity

- **Critical:** authentication or authorisation bypass, exposure of employee data, secrets or PII committed or logged, injection, unsafe file parsing.
- **Important:** incorrect calibration, movement or distribution results; data loss or corruption; missing validation that can corrupt data; unsafe or irreversible migrations; broken multi-user session edits; broken edge cases that fail in production; missing tests for access rules; regressions in existing Gherkin/Playwright coverage.
- **Nit:** minor improvements that do not affect correctness or security. Cap nits; do not flood the review.

## Always check

- Access scoping: any change touching `backend/app/access.py`, `auth.py` or `routers/` must keep every endpoint behind `require_user` or `require_admin` and limit results to the caller's visible employees.
- Imported identity or role columns must never grant permissions.
- Parameterised queries only. No string-formatted SQL with user input, and no user input reaching file paths, XML or workbooks unsafely.
- FastAPI dependency injection (`get_db`, `require_user`) for DB sessions and auth. No long-lived global sessions.
- Input validation on user-supplied fields (numeric, date, free text, uploads) and bounded upload sizes.
- Logging or error messages that include employee data, tokens, connection strings or full request bodies.
- Changes to `config.py` company-mode validation, CORS, auth config or response headers.
- Alembic migrations for schema changes: reversible where practical, safe on populated tables, one head. No raw DDL in application code.
- Concurrent session edits: flag missing revision or version checks and missing permission scoping on shared session data.
- Frontend: Rules of Hooks, typed props and API data, `dangerouslySetInnerHTML`, `innerHTML`, tokens in storage, new third-party dependencies.
- New dependencies: pinned versions, maintained, no known advisories.
- Real data or secrets in the diff, including fixtures and screenshots.
- New or changed logic has tests: pytest for backend, Vitest for components, Playwright for user journeys.
- Existing Gherkin scenarios stay executable; new calculation or multi-user features include at least one Playwright path.
- No fixed `waitForTimeout` or sleeps in Playwright tests; prefer role-based selectors or `data-testid`.

## Stack-specific notes

- Backend is synchronous today. Do not flag that as an issue, but flag blocking calls inside `async def` routes. Use Pydantic models for request and response; do not return raw SQLAlchemy models.
- Frontend: avoid broad `any`.

## Do not report

- Formatting, quotes, trailing commas, import order or line length (until Ruff and Prettier are enforced in CI, treat these as nits at most).
- Type errors already caught by the TypeScript compiler.
- Unused imports or variables already flagged by Ruff or ESLint.
- Naming preferences and pure style preferences that do not affect correctness.
- Generated files, lock files and `frontend/dist/`.
- Invented fixture data in tests (`example.invalid` emails).

## Legacy / imported code

- The baseline was imported from a contractor repository. Label pre-existing issues as **Pre-existing**. Do not require full remediation in the first PR unless they are Critical or Important (security or data integrity); open follow-up issues instead.
- Issues in code the PR did not touch: mention once as **Pre-existing** and do not block the PR.
- New code must meet the standards above.

## Review style

- Report only high-confidence issues, with file, line and a concrete fix.
- Group findings by severity, Critical first.
