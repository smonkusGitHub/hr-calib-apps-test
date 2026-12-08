# User acceptance test pack

User-perspective acceptance scenarios, fictional fixtures and executable browser tests. The run template starts every case as Not run; automated results and manual execution results are recorded separately.

## Test format

**Behaviour-driven development (BDD)** means agreeing observable examples with business users, developers and testers before implementing a change. **Gherkin** is a structured way to express them: Given a starting situation, When the user acts, Then the expected outcome follows. **Playwright** drives a real browser and checks those outcomes automatically. Gherkin is not automatically executable just because the sentences exist: step implementations or mapped browser tests are required.

```gherkin
Scenario: CAL-001 rating and rationale survive a fresh browser load
  Given a manager can calibrate an employee
  When the manager sets rating 5 and saves a rationale then reloads and reopens the employee
  Then the saved rating and exact rationale remain
  And the employee card visibly indicates a calibrated change
```

This pack documents existing behaviour retrospectively. Future enhancements should agree examples first. The files use standard [Gherkin syntax](https://cucumber.io/docs/gherkin/reference/); the runner is [Playwright Test](https://playwright.dev/docs/intro). There is no Cucumber execution layer in this candidate. CI parses the Gherkin, validates IDs and checks that each `@automated` ID is present in the browser specification; it does not execute all 83 scenarios through Gherkin.

## Coverage and execution modes

- [Case register](CASE_REGISTER.md): 83 named scenarios across access, imports, calibration, details, sessions/filters, curves, dashboards/movement, reports/history, configuration/reset and operational quality.
- `@automated`: seven mapped Playwright cases in `frontend/e2e/acceptance.spec.ts`. They use an actual local FastAPI server and real Chromium, without mocked network responses. They cover first access, manager scope, persistence, later-moderator history, drag movement, compact/profile state and basic curve controls. The history case checks detailed API evidence after the user workflow. It does not yet automate the expanded history UI.
- `@manual`: remaining 76 scenarios, including mathematical reconciliation, report content, imports/reimports, role changes, accessibility and destructive controls. Execute their Given/When/Then steps using [data and oracles](DATA_AND_ORACLES.md) and [walkthroughs](USER_WALKTHROUGHS.md).
- `@company`: requires IT's isolated corporate assessment environment. A simulated persona cannot prove Entra, MFA, private networking or restore.
- `@blocked-*` / `@decision-required`: expected acceptance behaviour remains blocked by the referenced issue/decision. Record **Blocked** or **Fail**, not Pass, when the gate is unmet. Retest after closure.
- `@destructive`: disposable QA dataset only. Run last, record the pre-reset counts and restore/reload between reset scenarios. Never point these tests at a working review or production dataset.

Company Configure provides Data, View data, Reviews, Definitions and Categories/bands. Theme configuration, bulk reset/clear and organisation Activity are currently fictional-review functions. Per-employee calibration history is available in normal company mode. Record the tested profile with the result.

Priorities: **P0** access/data integrity; **P1** core functionality/usability; **P2** enhancement. Priority is independent of execution mode.

## How the test team runs the pack

1. Record candidate commit, build/package hash, environment, database type, browser/version, tester, date and fixture version in a copy of [RUN_TEMPLATE.md](RUN_TEMPLATE.md). Assign independent HR and IT reviewers.
2. Use a disposable environment with fictional data, record the business definitions being tested, and preserve a reset/reload baseline before destructive cases.
3. Use the generated fixtures for controlled score checks; separately use the owner-approved fictional 643-person extracts for realistic volume and source-row audit checks. Do not expect the ten-person browser fixture to have 643 records or rich historical data.
4. Run automated checks below and retain the HTML/JUnit results. Then execute every applicable manual case, recording actual outcomes and defect references. Company cases remain unexecuted until IT provisions their prerequisites.
5. Repeat critical cases with separate manager, HR, administrator and read-only identities. Use two browsers/contexts for concurrency and revocation. Include supported Edge/Chrome versions and IT's accessibility tooling.
6. Log defects with case ID, exact steps, expected/actual result, severity, commit and safe evidence. Retest fixes plus affected adjacent workflows. Do not mark a case passed based only on an older release's result.
7. Summarise passed/failed/blocked/not-run cases, open risks and sign-offs. Production recommendation requires all applicable P0s passed or formally accepted by the responsible CPA authority. No pass percentage alone is sufficient.

## Browser automation

Use Python 3.12 and Node 24. From the repo root create/activate a disposable `.venv` and install `backend/requirements.txt`. Then:

```text
cd frontend
npm ci
npm run test:acceptance
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npx playwright show-report
```

If your network blocks Playwright's browser download (`cdn.playwright.dev`), skip `npx playwright install` and use an installed browser instead: `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` (or `chrome`). CI does this with the runner's preinstalled Chrome.

Playwright's `webServer` launches `scripts/run_e2e.py` against an OS-temporary database, listening only at `http://127.0.0.1:8022`. An already-used port fails instead of reusing another application. Each browser gets a new context; tests execute serially against that run's fictional database. Persistence/history cases intentionally reuse their run's saved records, so the test fixture is not a general-purpose shared staging environment. The server asserts a fixture marker before API setup or writes. There is no configurable remote target or production-credential option. Your port-8011 database is untouched.

The generated HTML report and JUnit XML are in ignored `frontend/playwright-report/` and `frontend/test-results/`. Failed tests retain screenshots/traces for this fictional run; traces can include tokens and payloads, so treat them as restricted evidence and do not commit them. Current CI retains fictional test artifacts for seven days. This browser configuration proves Chromium only; Edge, screen-reader, corporate identity, PostgreSQL and private-network acceptance remain separate.

To edit scenarios, retain their IDs, edit the `.feature` files and run `npm run test:acceptance -- --write` to regenerate the register. Update the corresponding browser case before marking a new scenario `@automated`. Do not edit an executed run sheet to hide a failed result; create a new retest record.
