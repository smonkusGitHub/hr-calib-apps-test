# Project state

Maintained reference for continuing work in fresh sessions. **Replace outdated content rather than appending history.** Git keeps earlier versions. Last updated 2026-11-27 (all requested batches, 1 to 7, deployed; production checks for Batches 6 and 7 still to be done by hand).

## 1. Project and authoritative source

- **Purpose:** HR performance calibration for CPA Australia (PDP evidence, moderation, year-on-year movement, team distributions). The data is sensitive. See [README.md](../README.md) and [ARCHITECTURE.md](ARCHITECTURE.md).
- **Architecture:** FastAPI (sync SQLAlchemy, Alembic) serves a React/Vite SPA from one origin on Azure App Service `app-web-hr-calib-prod-ae-01`, with PostgreSQL `psqldb-hr-calib-prod-ae-01` and Entra ID sign-in.
- **Authoritative source:** `github.com/cpaaustralia/cpa-hr-calib-apps`, branch `main`, local clone `C:\src_github\cpa-hr-calib-apps`.
  - `main` is at `b0022aa` (PR #38, Batch 7). It was **deployed to production** on 2026-11-27. Batches 6 and 7 have no schema change, so production stays at schema **0015**. Earlier deployments: Batch 6 at `7844cb2` (0015, `verify-schema.sql` every row OK), Batch 4 at `fffc075` (0015), Batch 3 at `f6aa0d2` (0014), Batch 2 at `a0cb2a2` (0013), and Batches 1 and 5 at `a380058`.
- **Open work:** no batch in progress.
  - Production checks for Batches 6 and 7 (the automated smoke test is off) and stakeholder testing of Batches 1 to 7 (§5).
  - Editing the published About text if it mentions the old .8 rule.
  - The older known gaps (§4).
  - **Process:** after each deployment, a small docs-only PR records the deployed commit and database version here (agreed 2026-11-26).
- **Older copies:** the code was imported from a contractor repository. Treat any contractor copy, and the closed PRs #3, #6, #7, #16 and #17, as superseded. **Unknown:** where other local or contractor copies live.

## 2. Agreed business rules

Status labels: **Agreed** means stated as agreed in a PR or by the product owner. **Implemented** means in code on `main`. **Assumption** means not confirmed.

| Rule | Status |
|---|---|
| **Rating categories (replaces the .8 rule):** prior-year, weighted self, leader and chart scores round **half up at .5** on the exact value, clamped to 1–5: 1 < 1.5; 2 = 1.5 to < 2.5; 3 = 2.5 to < 3.5; 4 = 3.5 to < 4.5; 5 ≥ 4.5 (3.49 → 3, 3.73 → 4, 2.45 → 2, 4.5 → 5, 0.5 → 1). Never pre-rounded to one decimal. | Agreed by the product owner 2026-11-25. Implemented and deployed (Batch 1) in [rating_rules.py](../backend/app/rating_rules.py) and `ratingCategory` in [selectors.ts](../frontend/src/selectors.ts). |
| The complete weighted self average is calculated (Decimal) **before** rounding. | Agreed and implemented. PRs #23 and #27. |
| Current official reviewer ratings stay whole numbers. | Agreed. The code also passes them through the .8 rule, which has no effect on whole values. |
| **Movement = current rating − rounded prior-year rating.** ▲ for improvement, ▼ for decline, a blue "=" for no change. Missing ratings stay missing. | Agreed and implemented (`movementValue`). See the conflict history in §4. |
| Raw scores, raw weights and source evidence are kept. Rounded values sit alongside them. | Agreed and implemented. |
| **Weights:** one style per PDP file. If every non-zero weight is ≤ 1, the file is fractions (0.125 → 12.5%); otherwise percentages. Mixed files are rejected. The weight is converted once, from the retained raw value. Legacy imports recorded as "percent" are re-derived without a re-upload. | Implemented ([weights.py](../backend/app/weights.py)). PR #27 calls this "the agreed automatic rule". It replaced the explicit picker from PR #26. |
| **Automatic manager access:** an active Workforce employee with an administrator-imported Entra mapping gets a manager account on sign-in, scoped to their descendants and excluding their own record. Nobody has to create the account by hand. | Implemented behind `DEFAULT_MANAGER_ACCESS` (code default off) in [default_access.py](../backend/app/default_access.py). The product owner states it **has been enabled** (2026-11-25); do not reimplement or switch it off. |
| **Revocation:** default access never reactivates a deactivated account and never overrides an explicit account or role. It is re-checked on every request: turning the switch off, removing the mapping or the employee becoming inactive removes access. An admin edit makes the account explicit. | Implemented and tested (`test_default_access.py`). |
| **Manager selection (Batch 7):** managers and HR partners can choose, as Manager proxy or a new session's manager, any authorised root and any manager with current reports below it, strictly inside their authorised trees; built before saved-view hiding, de-duplicated, searchable. Choosing one only narrows the view; own-record exclusion, view-only grants and calibration locks are unchanged, and the server refuses managers outside the trees. Sessions can't change manager after creation (no edit feature). | Agreed by the product owner 2026-11-27. Implemented and deployed in Batch 7. |
| **PDP completion metrics (Batch 7):** denominator = everyone in the Dashboard scope (review year, access, view/session, filters) including missing ratings and review exclusions. Self complete = calculated weighted self rating present. Official complete = original overall reviewer rating present, moderated or not. In the distribution = not review-excluded and `rating_overall_calibrated` present (the chart's rule; it equals the original unless moderated, and a rating cleared in moderation stays missing). Excluded = everyone else, counted once: review exclusion (by reason) before missing rating; included + excluded = total. | Agreed by the product owner 2026-11-27. Implemented and deployed in Batch 7. |
| **Visibility:** managers see their reporting descendants. HR partners never see their own record. Proxy (team) grants cover a manager's complete descendant team, either view-only or view-and-calibrate. Actions are recorded as the signed-in person. A grant is refused if the manager has no current reports. Hierarchy filters never widen access. | Implemented. PRs #24 and #27. |
| Import identity and role columns never grant permissions. Access comes only from admin invitations, proxy grants and the default-access exception above. | Hard rule in [CLAUDE.md](../CLAUDE.md). |
| **Workforce fields:** approved columns are kept whole in snapshots. `employees.email` was added (0012). Columns that aren't imported are listed in the preview. Pay and date-of-birth columns are rejected. | Implemented. See [WORKFORCE_FIELDS.md](WORKFORCE_FIELDS.md). |
| **OLT flag:** the Workforce `OLT` column holds `1` for OLT or blank for not OLT, and any other value is rejected. A missing column means nobody is OLT. The flag belongs to the individual only and never grants access. | Agreed 2026-11-25/26. Implemented and deployed (Batch 2). From Batch 6 (deployed) the only OLT control is the OLT field in the standard Filters panel. |
| **Saved-view exclusions (View settings):** per selected employee, Self hides that individual's record/pill and appraisal; Team hides their descendants; both hide both; neither hides nobody by that rule. "Self" is the selected individual, not the signed-in user. Saved views hide assessments, **not** reporting relationships: the hidden person's real name stays in Reports to, Comparison headings and grouping, and their ID (and the view's root) stays in the hierarchy metadata so descendants can be found. Hidden ratings and evidence are never returned and never enter totals. Choices form a union: clearing one never reveals someone still hidden by another. | Agreed by the product owner 2026-11-26. Implemented and deployed in Batch 6; this replaces the former "Manager withheld for session" redaction. |
| **Lock access:** a separate Configure → Lock access screen for administrators over the eligible population (current employees with reports plus manager and HR partner accounts). Nobody is locked by default, and listing never creates accounts or locks. Locking a mapped manager who has never signed in creates their normal default manager account already locked; unlocking leaves it in place. **Lock all managers** locks only eligible Manager-role people (manager accounts and mapped managers not yet signed in) and leaves HR partners and administrators unchanged; HR partners can still be locked individually or by an explicit selection. It is a one-off action on the current population (confirmed count), not a default for future managers. Administrators and people without a mapping can't be locked. | Agreed by the product owner 2026-11-26 (Manager-only Lock all confirmed the same day). Implemented and deployed in Batch 6. |
| **Correcting an Entra identity:** keep the mapping-import safeguard; use deactivate → import corrected mapping → new sign-in or re-invite → optional Remove. Locks, roles and proxy grants belong to the account record, so the new account starts unlocked with no proxies until re-applied. No new identity-management feature. | Agreed by the product owner 2026-11-26. Documented in [WORKFORCE_FIELDS.md](WORKFORCE_FIELDS.md#correcting-someones-entra-identity-approved-process) and covered by a pytest. |
| **Entra mapping import:** a separate CSV (`Employee ID,Entra Object ID`) with preview, then an all-or-nothing confirm for that exact file. Rows left out of a later file are kept. Workforce uploads never touch mappings. A mapping alone grants no access. | Implemented. PR #25. |

## 3. Completed work (merged to `main` unless stated)

- **#5, #8–#10, #21:** production pipeline, manual database upgrades, a schema check, a first-administrator SQL script and an opt-in smoke test.
- **#11–#12:** Entra SSO (PKCE), server security hardening and migration 0011.
- **#13–#15, #18–#19:** crash fixes, the Activity, Theme and Access screens.
- **#22–#24:** company Access fixes, SPA cache headers, self-rating rounding, admin people search, HR team grants.
- **#25:** migration **0012** (identity mappings and `employees.email`) and the Workforce field audit.
- **#26:** "=" badge and searchable account list. Its weight picker was superseded by #27.
- **#27:** .8 rule, weights rule, About editing under the CSP, CSV with BOM, hierarchy filters and grouping, proxies, default manager access. No schema change.
- **#28:** [DATABASE_ERD.md](DATABASE_ERD.md).
- **#29:** this project-state reference and the session-start rule.

### Batch 1 — Moderation changes and Comparison grouping (PR #30; deployed 2026-11-25)

- **Rating rule:** half up at .5 replaces the .8 rule everywhere categories are derived. About text, the Curve tooltip and the Drawer tooltip were updated. Raw scores are unchanged. There is no migration: categories are derived on read, so once deployed, existing Movement and distribution figures will change. **Action:** if published About content (stored in the database) mentions the .8 rule, an administrator must edit it after release.
- **Moderation changes** ([Modals.tsx](../frontend/src/components/Modals.tsx)):
  - Overall self rating shows the raw weighted score. The new **Calculated leader rating** (`calculated_rating`, the PDP "Calculated Overall Goal Rating") sits before Original.
  - Both columns are numeric to at most 2 decimal places (`formatScore2dp`) and sort with missing values last.
  - In the CSV, missing scores are empty cells.
- **Comparison and Dashboard "Direct report and descendants":**
  - New `GET /api/comparison-groups`, built by [comparison_groups.py](../backend/app/comparison_groups.py), returns server grouping from the authorised hierarchy.
  - Effective roots come from the proxy perspective, else the saved view's manager, else the topmost team roots. Administrators get the top of the hierarchy.
  - Peer proxy teams combine into one set of columns, and overlapping grants are de-duplicated.
  - A direct report hidden in a saved view keeps a column by name only, with their own record absent.
  - The Comparison-only manager dropdown was removed. The client hierarchy is only a fallback if the call fails.
- **Tests added:**
  - [test_comparison_groups.py](../backend/tests/test_comparison_groups.py)
  - [ComparisonView.test.tsx](../frontend/src/components/ComparisonView.test.tsx)
  - [ChangesModal.test.tsx](../frontend/src/components/ChangesModal.test.tsx)
  - rule-boundary tests in pytest and Vitest
  - scenarios FLT-005 to FLT-007, REP-004, REP-005 and CHART-003, with Playwright cases FLT-005 to FLT-007 and REP-005

### Batch 5 — Remove redundant account records (PR #31; deployed 2026-11-25)

- **What it does:** Configure → Access → **Remove** permanently deletes a **deactivated** account record. The administrator must type `REMOVE`, the server rechecks the request, and the action is audited as `remove_account`. The endpoint is `POST /api/admin/users/{id}/remove`; the existing `DELETE /api/admin/users/{id}` still only deactivates.
- **Removed with it:** the account's proxies and saved-view memberships. Archived saved views it owned move to the acting administrator.
- **Kept:** history names (recorded at the time of each action) and identity mappings.
- **Refused for:** active accounts, your own account, and owners of active saved views.
- **Agreed behaviour (product owner, 2026-11-25):** removal is allowed even when, with default manager access on, the person is still mapped and current and will get a new default manager account at their next sign-in. The Access page warns beforehand (`regains_default_access_if_removed`) and says so afterwards.
- **Schema:** none. **Where:** [accounts.py](../backend/app/accounts.py) `remove_account`, and [default_access.py](../backend/app/default_access.py) `would_receive_default_access`.
- **Tests:** [test_account_removal.py](../backend/tests/test_account_removal.py), [CompanyAccess.test.tsx](../frontend/src/components/CompanyAccess.test.tsx), and Gherkin/Playwright AUTH-013.

### Batch 2 — PDF reports and OLT filter (PR #32; deployed 2026-11-26)

- **OLT:**
  - The Workforce import accepts an optional `OLT` column: `1` = OLT, blank = not OLT. Any other value, including `0`, is rejected as `invalid_olt`. A missing column means nobody is OLT, because the latest extract is authoritative.
  - Stored in the snapshot and in `employees.olt` (migration **0013**, [0013_employee_olt.sql](../database/upgrades/0013_employee_olt.sql), no backfill). Returned as `olt` on authorised employee records.
  - Filter: an "OLT filter" quick control (All / OLT / Not OLT) plus an OLT field in Filters. It applies to every view and report.
  - Individual only, never inferred, never grants access. The e2e fixture marks DEMO-A1 as OLT.
- **PDFs:** Download PDF on the Curve and on the Dashboard. The Dashboard PDF always contains Overview, Movement and Performers.
  - Built in the browser with jsPDF ([reportPdf.ts](../frontend/src/reportPdf.ts), [curveReport.ts](../frontend/src/curveReport.ts), [dashboardReport.ts](../frontend/src/dashboardReport.ts)).
  - Charts are redrawn off screen with their legends (`renderChartImage` in [ChartCanvas.tsx](../frontend/src/components/ChartCanvas.tsx)). Tables page with repeated headers.
  - Every page states the review year, view (saved view or proxy), filters and included/excluded counts. Nothing extra is fetched.
- **Tests:**
  - [test_olt.py](../backend/tests/test_olt.py) and the 0013 migration test
  - [reportPdf.test.ts](../frontend/src/reportPdf.test.ts), [dashboardReport.test.ts](../frontend/src/dashboardReport.test.ts), and the Curve/Dashboard download and OLT filter tests
  - Gherkin FLT-008, IMP-018 and REP-006, with Playwright FLT-008 and REP-006

### Batch 3 — Manager calibration lock (PR #33; deployed 2026-11-26)

- **What it does:** Configure → Access → **Lock calibration** / **Unlock calibration** on manager and HR partner accounts, with a "Calibration locked" badge.
  - Endpoint `PUT /api/admin/users/{id}/calibration-lock`, administrators only. Audited as `calibration_lock` / `calibration_unlock` and shown in Activity.
  - Stored in `app_users.calibration_locked` (migration **0014**, [0014_calibration_lock.sql](../database/upgrades/0014_calibration_lock.sql)). Nobody is locked by the upgrade.
- **Enforcement:**
  - [access.py](../backend/app/access.py) `visible_employee_ids(write=True)` returns nobody for a locked account, overriding native teams, proxy grants and saved views. `can_calibrate` becomes false.
  - `require_calibration_unlocked` returns a clear 403 on the rating, rationale and reason, eligibility and revert endpoints.
  - Reads, filters, exports, PDFs and saved-view settings still work.
  - The access revision changes on lock and unlock, so open sessions refresh and show the lock notice (`/api/me` reports `calibration_locked`).
- **Agreed (product owner, 2026-11-26):**
  - Managers and HR partners only. Administrators can't be locked, and a locked account can't be made an administrator until it's unlocked.
  - The lock survives sign-in, identity imports, deactivation and reactivation, and default access.
  - Removing a locked record is allowed; a mapped, current person then returns as an unlocked default manager, which is expected.
  - Locked managers keep their saved-view settings.
- **Tests:** [test_calibration_lock.py](../backend/tests/test_calibration_lock.py) and the 0014 migration test; Access, banner and Activity tests in Vitest; Gherkin and Playwright AUTH-014.

### Batch 4 — Clear calibrated data, Reset data and Activity columns (PR #34; deployed 2026-11-26)

- **Where:** Configure → Data → **Clear calibrated data** / **Reset data**, for administrators in company mode (no prototype mode). Logic in [data_maintenance.py](../backend/app/data_maintenance.py), thin routes in [routers/data.py](../backend/app/routers/data.py) under `/api/admin/data/...`. The prototype-only routes were retired.
- **Safeguards on both:**
  - A preview with exact counts of what changes or is deleted and what is kept, plus a token.
  - Confirmation needs the typed word (**CLEAR** or **RESET**) and the same token. Any later change makes the preview stale and the confirmation is refused; the screen then shows fresh counts.
  - One transaction under the data lock; audited as `calibrated_data_cleared` / `application_data_reset`.
- **Clear (all review years):**
  - Restores imported source ratings and clears rationales, reasons and post-import review flags, adding a reversal to history for each record.
  - Keeps evidence, Workforce data, review years, accounts, mappings, saved views, grants, **exclusion decisions** and **calibration locks**.
  - Refused while a review year is locked.
- **Reset:**
  - Removes employees, assessments, snapshots, **all** review years (the prototype keeps its starter year), decisions, calibration history and its audit detail (`calibration_history`, `rationale_reason`), saved views and grants, and import history.
  - Keeps accounts, roles, activation, calibration locks, administrator access, published settings, other audit entries, **identity mappings** and **account employee links**.
  - Migration **0015** ([0015_detach_employee_links.sql](../database/upgrades/0015_detach_employee_links.sql)) drops the foreign keys `employee_identities_employee_id_fkey` and `app_users_employee_id_fkey`, so mappings and links survive. They grant nothing without a current employee, and reconnect automatically when the same employee IDs are uploaded again.
- **Activity:** a **Columns** chooser adds review year, previous and new rating, rating change, calibration reason, rationale, previous rationale, role at the time and exclusion reason. Each is sortable and filterable, and the choice is remembered in that browser ([ActivityList.tsx](../frontend/src/components/ActivityList.tsx)).
- **Agreed (product owner, 2026-11-26):**
  - Reset does **not** check review locks; the typed word is the safeguard.
  - History audit detail is deleted with Reset.
  - The words are CLEAR and RESET.
  - The foreign-key change is approved.
- **Tests:**
  - [test_data_maintenance.py](../backend/tests/test_data_maintenance.py) and the prototype reset tests moved to the new endpoints in [test_revised_imports.py](../backend/tests/test_revised_imports.py); the 0015 migration
  - [ExtractLoader.test.tsx](../frontend/src/components/ExtractLoader.test.tsx), [ActivityList.test.tsx](../frontend/src/components/ActivityList.test.tsx)
  - Gherkin RESET-001 to RESET-005 and REP-007; Playwright RESET-001 to RESET-003 (disposable fixture, run last)

### Batch 6 — Exclusions, Lock access and OLT filter (PR #36; deployed 2026-11-26)

- **Confirmed cause of the empty "Luke's team view":** the checkboxes, request, stored choices and server visibility were correct (Self only stored just that person; their descendants were returned). But for a hidden manager the employee payload nulled `manager_employee_id` ("Manager withheld for session") and `ancestor_ids` left out hidden people and the view's root. Descendants were therefore detached from the root, and the client's manager proxy (`inPerspective` in App.tsx) and "Manager plus descendants" filter dropped them all. With all three direct reports Self-hidden, Calibrate was empty. Reproduced against the API and in Playwright.
- **Fix:** [routers/__init__.py](../backend/app/routers/__init__.py) keeps the real manager ID, name and position reference, and `ancestor_ids` uses `structural_ancestor_ids` in [access.py](../backend/app/access.py): outside a saved view unchanged; inside one also the view's hidden people and its root, as IDs only, within the view's team. The client hierarchy code needed no logic change (it already continues through `ancestor_ids`). Server visibility, the exclusion union and comparison grouping are unchanged.
- **Lock access:** [calibration_locks.py](../backend/app/calibration_locks.py) with thin routes in [routers/access.py](../backend/app/routers/access.py): `GET /api/admin/calibration-locks?q=&offset=&limit=`, `PUT .../{employee_id}`, `POST .../bulk`, `POST .../lock-all` (`expected_to_lock`; Manager-role people only). Reuses `set_calibration_lock`, the `calibration_lock` / `calibration_unlock` audit and the access-revision refresh. Screen: [LockAccess.tsx](../frontend/src/components/LockAccess.tsx) (also a tab in prototype Configure so Playwright can drive it). Access screen unchanged.
- **OLT:** the standalone toolbar selector, `oltChoice` / `withOltChoice` and the `oltFilter` context props were removed; the existing OLT field in Filters and its chip remain.
- **Tests:** [test_session_exclusion_hierarchy.py](../backend/tests/test_session_exclusion_hierarchy.py), [test_lock_access.py](../backend/tests/test_lock_access.py); three older assertions of the withheld-manager redaction were updated to the new agreed rule (test_access, test_cycle_imports, test_manager_hierarchy). [hierarchy.test.ts](../frontend/src/hierarchy.test.ts), [LockAccess.test.tsx](../frontend/src/components/LockAccess.test.tsx), OLT tests in selectors and ReviewEnhancements. Gherkin FLT-008 (updated), FLT-009, AUTH-015 (automated) and AUTH-016 (manual: pre-sign-in lock needs Entra mappings, covered in pytest); Playwright FLT-008, FLT-009, REP-006 (updated) and AUTH-015.

### Batch 7 — PDP completion status and descendant-manager selection (PR #38; deployed 2026-11-27)

- **Dashboard:** distribution full width; beneath it **PDP completion status** ([CompletionCard.tsx](../frontend/src/components/CompletionCard.tsx), `completionSummary` in [selectors.ts](../frontend/src/selectors.ts)), Calibration health and Moderation activity (content unchanged). Figures and definitions are in §2. Name lists are collapsed until opened and use the Dashboard's usual expandable employee row (the drawer is not shown on the Dashboard by design); filters never change.
- **Confirmed before building:** `rating_overall_calibrated` already falls back to the original overall rating (set at import, refreshed on re-import unless moderated, restored by Revert and Clear), so the card reuses the chart's `prop()` and includes valid unmoderated appraisals.
- **Manager selection:** cause was `/api/teams` and `session_root_allowed` using only `team_roots`. New `selectable_managers` in [access.py](../backend/app/access.py) feeds `/api/teams`, session creation and the Comparison perspective check. Manager proxy and Session manager are now searchable `ChoiceMenu`s (name, employee ID, department) in [SessionWorkspace.tsx](../frontend/src/SessionWorkspace.tsx).
- **Tests:** [test_selectable_managers.py](../backend/tests/test_selectable_managers.py); one assertion in test_comparison_groups updated from the old roots-only rule. [CompletionCard.test.tsx](../frontend/src/components/CompletionCard.test.tsx), Dashboard layout and searchable-proxy tests. Gherkin and Playwright DASH-005 and FLT-010; FLT-009 updated for the searchable proxy.

## 4. Outstanding issues and decisions

**Pending batches:** none. All requested batches (1 to 7) are deployed.

- **Batch 6 decisions (product owner, 2026-11-26):** Lock all managers is Manager-role only; the identity-mapping safeguard stays and the correction process is documented; the prototype Lock access tab is acceptable for tests, with prototype mode kept unavailable in company deployments.


- **`DEFAULT_MANAGER_ACCESS`:** stated as enabled by the product owner (2026-11-25). **Unknown:** whether automatic first-login access has been verified in production.
- **Movement direction history:** PRs #23–#27 changed direction and rounding several times. The agreed rule is current − prior, each categorised with the rating rule above (half up at .5 from Batch 1). Confirm that the PR #24 decision is formally withdrawn.
- **Weights:** a requirement-versus-implementation difference was noted but not recorded. **Unknown** what it was. A possible edge case is a percentage file whose weights are all ≤ 1 (for example 1%), which would be read as fractions.
- **Production checks still pending (from PR #27):** About edit and publish; existing weights showing 12.5%/25%; reports and CSV opened in Excel; Access and proxies with real accounts. Also the checks in PR #25 (email backfill count, mapping import, re-upload keeps mappings) and PR #23 (cache headers).
- **Admin own-record visibility:** **unknown** whether administrators are excluded from their own record.
- **Known gaps (CLAUDE.md):** no security-headers middleware, no rate limiting, no Ruff or ESLint, and no deployment slot. (`pytest` moved to `backend/requirements-dev.txt` and no longer ships to production.)
- **Usage and billing audit evidence:** **unknown.** Nothing was found in the repository or PRs.

## 5. Verification and deployment

| Item | Commit | Result |
|---|---|---|
| Batch 7 local checks (2026-11-27) | PR #38 (`400b602`) | pytest 515 passed, 5 skipped (6 new). Vitest 55 files, 288 passed. Build passed. `test:acceptance`: 113 scenarios, 24 automated. Playwright (Edge) 24 of 24 passed (destructive cases on the disposable fixture only). No schema change. |
| Batch 6 local checks (2026-11-26) | PR #36 (`2225caa`) | pytest 509 passed, 5 skipped (20 new). Vitest 54 files, 282 passed. Build passed. `test:acceptance`: 111 scenarios, 22 automated. Playwright (Edge) 22 of 22 passed (destructive cases on the disposable fixture only). No schema change. |
| Batch 4 local checks (2026-11-26) | PR #34 (`236ad17`) | pytest 489 passed, 5 skipped. Vitest 53 files, 273 passed. Build passed. `test:acceptance`: 108 scenarios, 20 automated. Playwright (Edge) 20 of 20 passed (destructive cases on the disposable fixture only). Database scripts regenerated (0015). |
| Batch 3 local checks (2026-11-26) | PR #33 (`91ea599`) | pytest 480 passed, 5 skipped (8 new: lock and migration 0014). Vitest 52 files, 266 passed. Build passed. `test:acceptance`: 105 scenarios, 17 automated. Playwright (Edge) 17 of 17 passed. Database scripts regenerated (0014). |
| Batch 2 local checks (2026-11-26) | PR #32 (`84ae039`) | pytest 472 passed, 5 skipped (17 new: OLT and migration 0013). Vitest 52 files, 263 passed. Build passed. `test:acceptance`: 104 scenarios, 16 automated. Playwright (Edge) 16 of 16 passed. Database scripts regenerated (0013). |
| Batch 5 local checks (2026-11-25) | PR #31 (`78bb6a3`) | pytest 455 passed, 5 skipped (9 new). Vitest 50 files, 250 passed. Build passed. `test:acceptance`: 101 scenarios, 14 automated. Playwright (Edge) 14 of 14 passed. |
| Batch 1 local checks (2026-11-25) | PR #30 (`1d25b15`) | pytest 446 passed, 5 skipped (includes 10 new comparison-group tests). Vitest 50 files, 247 passed. `npm run build` passed. `test:acceptance`: 100 scenarios, 13 automated. Playwright (Edge): full run 11/13 passed after 25.8 min on a slow machine (CHART-001 timed out on the About gate, and REP-005 setup was replaced with an API call); a targeted re-run of FLT-005/006/007, REP-005 and CHART-001 gave 5/5. No CI run, no deployment, no deployed verification. |
| Local tests (PR #27 description) | PR #27 head `3c17131` | pytest 427 passed, 5 skipped. Vitest 238 passed. Playwright (Edge) 9 passed. Build passed. 98 Gherkin scenarios. |
| CI on PR #38 | `400b602` | Success: test, browser-tests, secret-scan and the Snyk checks |
| CI on PR #36 | `2225caa` | Success: test, browser-tests, secret-scan and the Snyk checks |
| CI on `main` | `b0022aa`, `7844cb2`, `3b85324`, `a380058` | Success |
| Deploy production workflow | `b0022aa` (Batch 7) | Success, 2026-11-27, run `45939000295`; `database` approved at 0015 (no new script). Automated smoke test is off, so the app must be checked by hand. |
| Deploy production workflow | `7844cb2` (Batch 6) | Success, 2026-11-26, run `45755573668`; `database` approved at 0015 (no new script; `verify-schema.sql` every row OK). Automated smoke test is off, so the app must be checked by hand. |
| Deploy production workflow | `fffc075` (Batch 4) | Success, 2026-11-26; `database` applied 0015 |
| Deploy production workflow | `f6aa0d2` (Batch 3) | Success, 2026-11-26; `database` applied 0014 |
| Deploy production workflow | `a0cb2a2` (Batch 2) | Success, 2026-11-26, run `45723156022`; `database` applied 0013 |
| Deploy production workflow | `a380058` (Batches 1 and 5) | Success, 2026-11-25, run #12 |
| Production database | — | **0015** (unchanged by Batches 6 and 7; verified with `verify-schema.sql` 2026-11-26). |
| Verified in the deployed environment | — | **Not yet confirmed** for Batches 1 to 7. Stakeholder testing was requested on 2026-11-26 with a check list. A workflow success is not functional verification. |

Production checks outstanding (stakeholder testing):
- **Batch 1:** the Moderation columns and CSV; Comparison and Dashboard grouping (manager, peer-proxy HR partner, saved view with a hidden direct report); Movement and Curve under the new rule; About text that mentions the old .8 rule.
- **Batch 2:** the OLT filter after an extract with an OLT column, and an older extract still uploading; the Curve and Dashboard PDFs.
- **Batch 3:** lock a test manager, confirm changes are refused while viewing and exporting still work, then unlock.
- **Batch 4:** open both previews and check the counts and wording, then **Keep data**. **Never run Clear or Reset on production data to test them**: neither can be undone in the app, and recovery would need a database restore. Try Activity → Columns.
- **Batch 5:** remove a deactivated test account and check the regain warning.
- **Batch 6 (after deployment; never run Clear or Reset):** recreate "Luke's team view" with three direct reports Self-only and confirm their descendants appear in Calibrate, under the Luke manager proxy, with a Manager plus descendants filter, in Comparison (named columns), the Dashboard and PDFs; check Team-only and overlapping rules. In Lock access, search beyond the first page, lock and unlock a test manager, lock a mapped manager who hasn't signed in and confirm their first sign-in is view-only, check individual, selected and Lock all managers locks persist after a refresh, that Lock all leaves HR partners unchanged (open it and **Cancel** unless HR has agreed to lock all managers). Confirm the OLT selector is gone and Filters → OLT works.

- **Batch 7 (after deployment; never run Clear or Reset or change employee records):** on the Dashboard, check the PDP completion figures against a known team (denominator, self and official completion, included/excluded reconciling, reasons), that names expand without changing filters, and the three-card layout on a narrow window. As an HR partner with a root grant, search the Manager proxy for a manager several levels down, open calibration and confirm only their team shows; create a session for them and reopen it; confirm a manager outside the grant isn't offered.

Running Clear or Reset for real is a business decision, not a test. Agree it with HR and the database administrator, confirm a recent backup or the restore window first, and tell managers beforehand.

## 6. Practical continuation

- **Commands:** see [CLAUDE.md](../CLAUDE.md#commands).
- **Releases:** follow [AZURE_COMPANY_DEPLOYMENT.md](../AZURE_COMPANY_DEPLOYMENT.md) and [database/README.md](../database/README.md). A schema change needs a migration plus `python scripts/generate-database-scripts.py`.
- **Local environment:**
  - Run Vitest from `C:\` (uppercase drive letter) in PowerShell, otherwise every file fails.
  - Local blockers: Airlock, a TLS-blocked Playwright browser install, and Snyk PRs dropping pip extras such as `PyJWT[crypto]` (see PR #3).
- **Test data:** use invented data with `example.invalid` addresses. Never commit extracts, credentials or employee evidence.

## 7. Working approach

- Work in small, clearly scoped iterations, one PR per concern.
- Preserve IT amendments, existing data, calibrations and raw evidence.
- Run focused tests during development and the full release checks (CI, build, E2E) before merging, without repeating them unnecessarily.
- Keep tool output concise. Don't add agents or expand the scope without agreement.
- Never claim production success from local tests or a green workflow alone.
