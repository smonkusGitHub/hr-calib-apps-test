# Acceptance case register

Generated from the Gherkin scenarios. Execution results are recorded separately; listing a case does not mean it passed.

| ID | User outcome | Priority / mode / gate | Scenario file |
| --- | --- | --- | --- |
| AUTH-001 | leader guide gates first access | @fictional-data @P1 @automated | [Feature](features/access.feature) |
| AUTH-002 | manager sees descendants but cannot request own or other-team records | @fictional-data @P0 @automated | [Feature](features/access.feature) |
| AUTH-003 | HR sees only explicitly granted teams | @fictional-data @P0 @manual | [Feature](features/access.feature) |
| AUTH-004 | uninvited and revoked accounts cannot enter | @fictional-data @P0 @manual @company | [Feature](features/access.feature) |
| AUTH-005 | company sign-in enforces approved assignments and MFA | @fictional-data @P0 @manual @company | [Feature](features/access.feature) |
| AUTH-006 | expired sessions fail safely | @fictional-data @P0 @manual @company | [Feature](features/access.feature) |
| AUTH-007 | shared links do not grant employee access | @fictional-data @P0 @manual | [Feature](features/access.feature) |
| AUTH-008 | read-only participants cannot moderate | @fictional-data @P0 @manual | [Feature](features/access.feature) |
| AUTH-009 | compact account list can be searched by name, employee ID or email | @fictional-data @P1 @manual @company | [Feature](features/access.feature) |
| AUTH-010 | default manager access is off until enabled and never overrides explicit access | @fictional-data @P0 @manual @company | [Feature](features/access.feature) |
| AUTH-011 | proxy teams and the manager-proxy perspective never widen access | @fictional-data @P0 @manual | [Feature](features/access.feature) |
| AUTH-012 | Access is one condensed surface | @fictional-data @P1 @manual @company | [Feature](features/access.feature) |
| AUTH-013 | administrators remove redundant deactivated account records | @fictional-data @P0 @automated | [Feature](features/access.feature) |
| AUTH-014 | administrators lock and unlock a manager's calibration | @fictional-data @P0 @automated | [Feature](features/access.feature) |
| AUTH-015 | administrators manage calibration locks in Configure and Lock access | @fictional-data @P0 @automated | [Feature](features/access.feature) |
| AUTH-016 | a mapped manager locked before first sign-in signs in locked | @fictional-data @P0 @manual | [Feature](features/access.feature) |
| CAL-001 | rating and rationale survive a fresh browser load | @fictional-data @P0 @automated | [Feature](features/calibration.feature) |
| CAL-002 | later moderation retains both actors and rationales in history | @fictional-data @P0 @automated | [Feature](features/calibration.feature) |
| CAL-003 | dragging moves the selected employee to the top of the destination | @fictional-data @P1 @automated | [Feature](features/calibration.feature) |
| CAL-004 | auto text uses the selected calibrated score | @fictional-data @P1 @manual | [Feature](features/calibration.feature) |
| CAL-005 | custom rationale edits are not silently overwritten | @fictional-data @P1 @manual | [Feature](features/calibration.feature) |
| CAL-006 | failed saves do not claim successful persistence | @fictional-data @P0 @manual | [Feature](features/calibration.feature) |
| CAL-007 | undo restores source score while retaining attributable history | @fictional-data @P0 @manual | [Feature](features/calibration.feature) |
| CAL-008 | missing-data moderation has an explicit rationale | @fictional-data @P1 @manual | [Feature](features/calibration.feature) |
| CAL-009 | new-in-role or leave category preserves evidence | @fictional-data @P0 @manual | [Feature](features/calibration.feature) |
| CAL-010 | locked cycles reject all moderation paths | @fictional-data @P0 @manual | [Feature](features/calibration.feature) |
| CAL-011 | concurrent moderators do not lose changes without notice | @fictional-data @P0 @manual @decision-required | [Feature](features/calibration.feature) |
| CFG-001 | definitions are edited within the table including guidance | @fictional-data @P1 @manual | [Feature](features/configuration-and-reset.feature) |
| CFG-002 | published content is safe and non-admin edits are denied | @fictional-data @P0 @manual | [Feature](features/configuration-and-reset.feature) |
| CFG-003 | theme preview stays local until explicitly saved | @fictional-data @P1 @manual | [Feature](features/configuration-and-reset.feature) |
| CFG-004 | theme contrast and configurable band limits are validated | @fictional-data @P1 @manual | [Feature](features/configuration-and-reset.feature) |
| CFG-005 | administrators can open, edit and save the About page under the production CSP | @fictional-data @P1 @automated | [Feature](features/configuration-and-reset.feature) |
| RESET-001 | clear calibration previews exact counts before a typed CLEAR confirmation | @fictional-data @P0 @automated @destructive | [Feature](features/configuration-and-reset.feature) |
| RESET-002 | clear calibration restores source ratings and keeps evidence, exclusions and locks | @fictional-data @P0 @automated @destructive | [Feature](features/configuration-and-reset.feature) |
| RESET-003 | reset data removes imported data and keeps accounts, settings and mappings | @fictional-data @P0 @automated @destructive | [Feature](features/configuration-and-reset.feature) |
| RESET-004 | retained identity mappings reconnect only when the same employees are uploaded again | @fictional-data @P0 @manual @destructive | [Feature](features/configuration-and-reset.feature) |
| RESET-005 | a stale preview is refused | @fictional-data @P0 @manual @destructive | [Feature](features/configuration-and-reset.feature) |
| CHART-001 | curve measures and collapsed benchmark sections are available | @fictional-data @P1 @automated | [Feature](features/curves.feature) |
| CHART-002 | percentage and count values reconcile to a hand-counted fixture | @fictional-data @P0 @manual | [Feature](features/curves.feature) |
| CHART-003 | leader and self decimal scores use the shared rating category rule | @fictional-data @P0 @manual | [Feature](features/curves.feature) |
| CHART-004 | current and last-year curves have distinguishable keys | @fictional-data @P1 @manual | [Feature](features/curves.feature) |
| CHART-005 | team breakdowns use meaningful configured categories | @fictional-data @P1 @manual | [Feature](features/curves.feature) |
| CHART-006 | organisation benchmarks reveal aggregates only | @fictional-data @P0 @manual | [Feature](features/curves.feature) |
| CHART-007 | calibration updates chart counts and target context | @fictional-data @P0 @manual | [Feature](features/curves.feature) |
| DASH-001 | stacked bars support organisational categories and share or count | @fictional-data @P1 @manual | [Feature](features/dashboard-and-movements.feature) |
| DASH-002 | manager level rollups count all descendants once | @fictional-data @P0 @manual | [Feature](features/dashboard-and-movements.feature) |
| DASH-003 | CEO and ELT are a separate level-zero view | @fictional-data @P1 @manual | [Feature](features/dashboard-and-movements.feature) |
| MOVE-001 | all movement transitions use the approved definitions | @fictional-data @P0 @manual | [Feature](features/dashboard-and-movements.feature) |
| MOVE-002 | missing history is grouped by current rating and no rating remains visible | @fictional-data @P0 @manual | [Feature](features/dashboard-and-movements.feature) |
| MOVE-003 | movement detail lists show position title and level | @fictional-data @P1 @manual | [Feature](features/dashboard-and-movements.feature) |
| DASH-004 | Dashboard defaults and the rating movement surface | @fictional-data @P1 @manual | [Feature](features/dashboard-and-movements.feature) |
| CHART-008 | Count option and tooltips with both measures | @fictional-data @P1 @manual | [Feature](features/dashboard-and-movements.feature) |
| DASH-005 | PDP completion status beneath a full-width rating distribution | @fictional-data @P0 @automated | [Feature](features/dashboard-and-movements.feature) |
| VIEW-001 | compact view and expanded employee details remain usable across selections | @fictional-data @P1 @automated | [Feature](features/employee-details.feature) |
| VIEW-002 | score surface separates overall leader and weighted self values | @fictional-data @P0 @manual | [Feature](features/employee-details.feature) |
| VIEW-003 | calibrated score replaces the primary overall metric | @fictional-data @P1 @manual | [Feature](features/employee-details.feature) |
| VIEW-004 | historical toggle shows read-only previous-year evidence | @fictional-data @P0 @manual | [Feature](features/employee-details.feature) |
| VIEW-005 | employees without a prior rating have no misleading year switch | @fictional-data @P1 @manual | [Feature](features/employee-details.feature) |
| VIEW-006 | PDP sections remain usable in a narrow drawer | @fictional-data @P1 @manual | [Feature](features/employee-details.feature) |
| VIEW-007 | movement label updates only with valid comparison history | @fictional-data @P1 @manual | [Feature](features/employee-details.feature) |
| VIEW-008 | goal weights display as percentages using the recorded weight unit | @fictional-data @P1 @automated | [Feature](features/employee-details.feature) |
| VIEW-009 | unchanged movement is a compact blue "=" status badge | @fictional-data @P1 @manual | [Feature](features/employee-details.feature) |
| VIEW-010 | goal self ratings are visible without expanding | @fictional-data @P1 @manual | [Feature](features/employee-details.feature) |
| FLT-001 | search and multi-condition filters use the visible authorised population | @fictional-data @P0 @manual | [Feature](features/filters-and-sessions.feature) |
| FLT-002 | filter values and operators are usable without clipped menus | @fictional-data @P1 @manual | [Feature](features/filters-and-sessions.feature) |
| FLT-003 | date and numeric boundaries are applied exactly | @fictional-data @P1 @manual | [Feature](features/filters-and-sessions.feature) |
| SES-001 | session hiding removes records from all presentation outputs | @fictional-data @P0 @manual | [Feature](features/filters-and-sessions.feature) |
| SES-002 | session membership never expands personal permissions | @fictional-data @P0 @manual | [Feature](features/filters-and-sessions.feature) |
| SES-003 | removing a grant clears an already-open workspace | @fictional-data @P0 @manual | [Feature](features/filters-and-sessions.feature) |
| FLT-004 | Manager plus descendants filter and the agreed filter order | @fictional-data @P0 @manual | [Feature](features/filters-and-sessions.feature) |
| FLT-005 | Direct report and descendants grouping in Calibration comparison and Dashboard | @fictional-data @P1 @automated | [Feature](features/filters-and-sessions.feature) |
| FLT-006 | peer proxy managers combine their direct-report columns | @fictional-data @P0 @automated | [Feature](features/filters-and-sessions.feature) |
| FLT-007 | a direct report hidden in View settings keeps their Comparison column | @fictional-data @P0 @automated | [Feature](features/filters-and-sessions.feature) |
| FLT-008 | OLT filter offers All, OLT and Not OLT | @fictional-data @P1 @automated | [Feature](features/filters-and-sessions.feature) |
| FLT-009 | saved-view Self and Team exclusions keep the reporting structure | @fictional-data @P0 @automated | [Feature](features/filters-and-sessions.feature) |
| FLT-010 | managers and HR partners choose any manager inside their authorised trees | @fictional-data @P0 @automated | [Feature](features/filters-and-sessions.feature) |
| IMP-001 | load Workforce independently | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-002 | load current PDP before historical PDP | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-003 | load historical PDP before current PDP | @fictional-data @P1 @manual | [Feature](features/imports.feature) |
| IMP-004 | PDP can precede Workforce without losing unmatched rows | @fictional-data @P1 @manual | [Feature](features/imports.feature) |
| IMP-005 | XLSX and CSV produce equivalent retained values | @fictional-data @P1 @manual | [Feature](features/imports.feature) |
| IMP-006 | worksheet detection avoids ambiguous extracts | @fictional-data @P1 @manual | [Feature](features/imports.feature) |
| IMP-007 | source audit reflects actual PDP columns and rows | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-008 | reloading current PDP preserves moderation and rationale | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-009 | Workforce reload preserves review decisions | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-010 | preview does not modify shared data | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-011 | invalid identity and hierarchy inputs are rejected | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-012 | malformed and oversized inputs fail without a partial load | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-013 | workbook formulas macros and external links are rejected | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-014 | repeat and concurrent uploads cannot silently overwrite data | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-015 | strict corporate ingestion rejects forbidden headers and records the rejection | @fictional-data @P0 @manual @company @blocked-ingestion | [Feature](features/imports.feature) |
| IMP-016 | historical refresh does not change the active calibrated year | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-017 | goal weights are read automatically, converted once and never chosen by administrators | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| IMP-018 | optional OLT column in the Workforce extract | @fictional-data @P0 @manual | [Feature](features/imports.feature) |
| QUAL-001 | keyboard and assistive labels support critical workflows | @fictional-data @P1 @manual | [Feature](features/quality-and-operations.feature) |
| QUAL-002 | zoom and long content do not obscure actions | @fictional-data @P1 @manual | [Feature](features/quality-and-operations.feature) |
| QUAL-003 | network errors and empty states explain recovery | @fictional-data @P1 @manual | [Feature](features/quality-and-operations.feature) |
| QUAL-004 | agreed volume and response targets are measured | @fictional-data @P1 @manual @company @decision-required | [Feature](features/quality-and-operations.feature) |
| OPS-001 | company startup fails closed on unsafe settings | @fictional-data @P0 @manual @company | [Feature](features/quality-and-operations.feature) |
| OPS-002 | private ingress and corporate identity are verified in IT infrastructure | @fictional-data @P0 @manual @company | [Feature](features/quality-and-operations.feature) |
| OPS-003 | backup restoration preserves decisions and scope | @fictional-data @P0 @manual @company | [Feature](features/quality-and-operations.feature) |
| OPS-004 | retention export handling and operational alerts have named owners | @fictional-data @P0 @manual @company @decision-required | [Feature](features/quality-and-operations.feature) |
| OPS-005 | assessment results identify the tested release | @fictional-data @P0 @manual @company | [Feature](features/quality-and-operations.feature) |
| REP-001 | default report contains score and calibration rationale without PDP detail | @fictional-data @P0 @manual | [Feature](features/reports-and-history.feature) |
| REP-002 | selected report sections match preview print and PDF | @fictional-data @P0 @manual | [Feature](features/reports-and-history.feature) |
| REP-003 | reports respect authorisation and session exclusions | @fictional-data @P0 @manual | [Feature](features/reports-and-history.feature) |
| HIST-001 | history records readable authorship and retained explanations | @fictional-data @P0 @manual | [Feature](features/reports-and-history.feature) |
| HIST-002 | administrator activity supports meaningful inspection | @fictional-data @P1 @manual | [Feature](features/reports-and-history.feature) |
| HIST-003 | company administrators can access the agreed organisation audit path | @fictional-data @P0 @manual @company @blocked-audit | [Feature](features/reports-and-history.feature) |
| REP-004 | report scores show their description using the shared rating category rule | @fictional-data @P0 @manual | [Feature](features/reports-and-history.feature) |
| REP-005 | Moderation changes table and CSV include the raw self and calculated leader scores and open cleanly in Excel | @fictional-data @P0 @automated | [Feature](features/reports-and-history.feature) |
| REP-006 | Curve and complete Dashboard PDFs | @fictional-data @P0 @automated | [Feature](features/reports-and-history.feature) |
| REP-007 | Activity offers optional detail columns | @fictional-data @P1 @manual | [Feature](features/reports-and-history.feature) |
