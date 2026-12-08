@fictional-data
Feature: Imports
  User-facing acceptance criteria for the CPA calibration application.

  @P0 @manual
  Scenario: IMP-001 load Workforce independently
    Given the QA workspace is empty and the approved fictional Workforce fixture is available
    When the administrator selects Workforce and previews then commits the file
    Then employee identities and reporting lines match the fixture
    And no ratings are invented
    And the upload audit view contains only approved retained source fields

  @P0 @manual
  Scenario: IMP-002 load current PDP before historical PDP
    Given Workforce is loaded and the current and prior-year fixtures are available
    When the administrator loads current PDP for 2026 then historical PDP for 2025
    Then current overall ratings come from 2026 Overall Rating fields
    And LY values and evidence come from 2025
    And the active calibration year stays 2026

  @P1 @manual
  Scenario: IMP-003 load historical PDP before current PDP
    Given only Workforce is loaded
    When the administrator loads 2025 history then 2026 current PDP
    Then the final current and historical evidence matches IMP-002
    And no earlier upload is silently treated as the current year

  @P1 @manual
  Scenario: IMP-004 PDP can precede Workforce without losing unmatched rows
    Given the QA workspace is empty
    When the administrator uploads PDP first and matching Workforce afterwards
    Then unmatched source rows are retained for administrator review
    And matching employees become visible after Workforce loads
    And unmatched people do not leak into team views

  @P1 @manual
  Scenario: IMP-005 XLSX and CSV produce equivalent retained values
    Given equivalent values-only CSV and XLSX versions of the approved fixture exist
    When the administrator loads each format in separate clean QA workspaces
    Then identities and ratings and comments agree
    And numeric weights follow the fixed percentage convention
    And decimal ratings are not rounded during ingestion

  @P1 @manual
  Scenario: IMP-006 worksheet detection avoids ambiguous extracts
    Given workbooks contain renamed extract tabs and either one or two matching worksheets
    When the administrator previews each workbook
    Then one matching worksheet is detected by columns
    And two matching worksheets are rejected with an actionable message
    And no data is committed

  @P0 @manual
  Scenario: IMP-007 source audit reflects actual PDP columns and rows
    Given a PDP fixture has nine rows for one employee and contains no email or position ID
    When the administrator inspects the PDP data view after loading
    Then exactly the nine uploaded rows are represented
    And generated presentation rows are not extra extract rows
    And email and position ID are not added from Workforce

  @P0 @manual
  Scenario: IMP-008 reloading current PDP preserves moderation and rationale
    Given an employee has a calibrated score and recorded rationale and history
    When the administrator replaces that year with a changed current PDP extract
    Then the submitted evidence refreshes
    And the calibrated decision and rationale and history remain
    And unmoderated employees follow refreshed source values

  @P0 @manual
  Scenario: IMP-009 Workforce reload preserves review decisions
    Given current and historical PDP and calibrations already exist
    When the administrator uploads refreshed Workforce with changed reporting lines
    Then PDP evidence and calibrations remain
    And access follows the new hierarchy
    And source identity fields do not grant application roles

  @P0 @manual
  Scenario: IMP-010 preview does not modify shared data
    Given an administrator has selected a valid replacement file
    When the administrator reviews warnings then cancels before commit
    Then existing data and decisions remain unchanged
    And the preview clearly separates errors from warnings requiring acknowledgement

  @P0 @manual
  Scenario: IMP-011 invalid identity and hierarchy inputs are rejected
    Given fixtures contain duplicate employee identities or a reporting cycle or invalid manager positions
    When the administrator attempts preview and commit
    Then validation identifies the offending relationship or identity
    And no partial population replaces the existing organisation

  @P0 @manual
  Scenario: IMP-012 malformed and oversized inputs fail without a partial load
    Given the fixture variants include missing headers and a corrupt workbook and a file over 25 MB
    When the administrator uploads each invalid file
    Then each invalid file is rejected with an understandable message
    And existing data remains intact
    And internal traces and secrets are not exposed

  @P0 @manual
  Scenario: IMP-013 workbook formulas macros and external links are rejected
    Given invalid fixtures contain a formula or macro or external workbook link
    When the administrator attempts to upload them
    Then unsupported workbook content is rejected
    And no formula executes and no external resource is fetched

  @P0 @manual
  Scenario: IMP-014 repeat and concurrent uploads cannot silently overwrite data
    Given two administrators preview against the same revision
    When one administrator commits and the other commits the stale preview or repeats the same upload
    Then the repeated batch is idempotent or clearly reported
    And stale state requires a refreshed preview
    And no mixed partial upload is committed

  @P0 @manual @company @blocked-ingestion
  Scenario: IMP-015 strict corporate ingestion rejects forbidden headers and records the rejection
    Given the company-approved schema and harmless invalid fixtures with DOB or Salary or Bank Details aliases are available
    When an administrator uploads each invalid Workforce and PDP file
    Then the whole disallowed upload is rejected before staging
    And a sanitized rejection audit is recorded without field values
    And no prohibited content is retained

  @P0 @manual
  Scenario: IMP-016 historical refresh does not change the active calibrated year
    Given both years are loaded and current-year moderation exists
    When the administrator replaces only the historical PDP
    Then LY ratings and evidence refresh
    And current-year ratings and rationales remain unchanged
    And comparison selectors still identify the intended years

  @P0 @manual
  Scenario: IMP-017 goal weights are read automatically, converted once and never chosen by administrators
    Given a PDP extract whose goal weights are written as fractions such as 0.125 and 0.25
    When the administrator uploads Current PDP data
    Then no goal weight format is asked for
    And employee details show 12.5% and 25% weightings
    And a percentage extract with weights such as 12.5 and 25 shows 12.5% and 25%, not 1250% or 0.125%
    And previously loaded fraction data shows 12.5% and 25% without a re-upload
    And an extract mixing 0.125 with 25 is rejected with a message to correct it upstream
    And the weighted self rating is unchanged

  @P0 @manual
  Scenario: IMP-018 optional OLT column in the Workforce extract
    Given a Workforce extract with an OLT column
    When an administrator previews and confirms the upload
    Then 1 marks the employee as OLT and a blank cell marks them as not OLT
    And any other value, including 0, is rejected in the preview
    And an older extract without the column still imports, and nobody is then marked as OLT
