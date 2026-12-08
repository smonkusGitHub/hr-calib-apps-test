# Manual user walkthroughs

Use the case register for formal coverage and record each case separately. These paths help a tester find the controls; they do not replace the scenario's expected outcome. Names below refer to the present UI and can be adapted only when the test team records the change.

## Prepare and load

1. Open the isolated QA app as Administrator. Confirm the dataset/environment banner and capture the commit/fixture baseline.
2. Configure → Data → select **Workforce**, drop one generated file, Review upload, inspect validation/warnings, acknowledge only reviewed warnings, then commit/load. Cancel a separate preview to test non-commit behaviour.
3. Select **Current PDP data**, enter 2026, upload `pdp-2026.csv`, review and commit. Select **Historical PDP data**, use 2025, review and commit `pdp-2025.csv`.
4. Configure → View data: choose each source/year. Check headers, employee IDs and source-row counts against the manifest; specifically verify absence of Workforce-only fields in PDP. Reconcile overall-only rows and goal rows, not generated display sections.
5. Map/invite the intended test managers and HR users to the generated manager identities and explicit grants. Do not expect uploaded roles or emails to create accounts. Record who has view-only versus calibration permission.

## Calibrate and verify persistence

1. Sign in as a manager using a separate browser context. Acknowledge About if required. Open Calibrate; search a known authorised employee.
2. Open their drawer and record original Overall, Leader, Self weighted and LY. Use **Edit rating** to change Overall to a different score.
3. Choose **Auto text**, verify the destination rating is inserted, add a uniquely identifiable fictional explanation, and **Save rationale**. Capture the result, authorship and calibrated highlight.
4. Reload the browser, sign back in if required, reopen the employee and verify score/rationale. Confirm through the scoped API or an independent administrator if assigned by the test lead.
5. Use a second authorised moderator to change the same employee with another explanation. Expand history beside the rationale; verify chronological from/to scores, both actors and both explanations.
6. Refresh the PDP source with changed evidence but the same stable employee identity. Verify both moderation decisions remain attributable and the current calibrated score/rationale are preserved. Separately verify unmoderated scores follow refreshed source.
7. Exercise drag-and-drop, Recent moves, Simple view, alphabetical sorting, category visibility, Show more persistence and keyboard Edit rating without changing the test scope.

## Compare evidence and charts

1. In the drawer switch TY/LY and each PDP section. Use year-coded fixture comments to verify which year is shown. LY must not offer calibration edits; no-history employees must not display a misleading toggle.
2. Open Curve. Choose the recorded subset/filter; reconcile all five counts manually. Toggle Percentage/Ratings and inspect tooltip units. Enable overall, calibrated, leader and self curves with LY; verify solid/dotted keys and numeric buckets.
3. Expand Your team and Organisation independently. Test grouping boundaries, the whole-group benchmark rule and small-group suppression. Organisation comparisons must not make outside employees searchable/openable.
4. Dashboard → Overview: change stacked-bar category and Share/Count. For manager levels, use the recorded hierarchy to total descendants by hand and check no duplication. Check CEO/ELT separately.
5. Dashboard → Movement: use Team=Oracle, compare category counts with the manifest, drill into the corresponding people and check titles/levels. Moderate a known subject and verify its category moves immediately.

## Report, configure and reset

1. Download report: inspect the default, then choose one optional section at a time and a mixed selection. Compare preview, PDF text and print; omitted comments must be absent, and hidden/out-of-scope people must not be embedded.
2. As Administrator edit definitions guidance and other cells, About safe content, category bands and theme. Test cancel/reload/conflict paths as well as explicit publication. As manager attempt the same write via a direct approved test request; denial is required.
3. In the fictional review profile inspect Activity search/filter/sort and open a change. Organisation Activity is currently a fictional-review screen; record that profile limitation separately from normal scoped employee history.
4. Run reset cases last on the disposable fixture. Open **Clear calibrated data**, record stated counts and scope before typing, test cancel/wrong text/stale revision, then confirm correctly. Verify source remains and the declared decision/rationale/history behaviour.
5. Reload a fresh fixture, record **Reset data** counts, confirm correctly and restart. Check empty state, no automatic reseeding and exactly which accounts/audit metadata remain. Reconcile with the application's declared reset scope; do not describe a calibration-record count as every SQL row.

## Failure and company checks

Test network loss while saving, stale previews, simultaneous moderators, grant revocation while a drawer is open, long text, keyboard navigation and zoom. Use approved developer tools and fictional payloads for direct API negative checks. Do not load-test a shared review app or exercise destructive requests without the test environment owner's authorization.

Company-environment cases cover actual corporate identity, assignment, MFA, private access, PostgreSQL and backup/restore. Their results are separate from local simulated-account tests. Performance, concurrency and retention cases use the recorded business expectations.
