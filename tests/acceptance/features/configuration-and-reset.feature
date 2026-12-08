@fictional-data
Feature: Configuration And Reset
  User-facing acceptance criteria for the CPA calibration application.

  @P1 @manual
  Scenario: CFG-001 definitions are edited within the table including guidance
    Given an administrator is viewing rating definitions
    When the administrator edits guidance and each definition dimension then saves and reloads
    Then all edited cells retain their values
    And the side-by-side rating columns remain aligned and readable

  @P0 @manual
  Scenario: CFG-002 published content is safe and non-admin edits are denied
    Given an administrator has edited About content with harmless HTML and an unsafe link or script fixture
    When the content is published and viewed by a manager who also attempts an edit
    Then approved formatting renders
    And executable markup and unsafe links do not execute
    And the manager cannot publish content

  @P1 @manual
  Scenario: CFG-003 theme preview stays local until explicitly saved
    Given the administrator has a saved theme
    When the administrator selects another preset and adjusts colours without saving then cancels
    Then the preview updates live
    And the published app and another user remain unchanged
    And a later explicit save applies consistently across screens

  @P1 @manual
  Scenario: CFG-004 theme contrast and configurable band limits are validated
    Given an administrator enters unreadable colour contrast or overlapping band thresholds
    When the administrator attempts to save
    Then invalid settings are rejected clearly
    And the prior configuration remains
    And valid settings persist and classify exact boundaries as specified

  @P1 @automated
  Scenario: CFG-005 administrators can open, edit and save the About page under the production CSP
    Given an administrator opens About
    When the administrator selects Edit page and then Save page
    Then the page editor loads without a blocked stylesheet error
    And a clear saved confirmation is shown
    And non-administrators cannot save About content

  @P0 @automated @destructive
  Scenario: RESET-001 clear calibration previews exact counts before a typed CLEAR confirmation
    Given the disposable QA fixture has known changed ratings, rationales, reasons and history
    When an administrator opens Clear calibrated data in Configure and Data
    Then the preview states the all-review-years scope and what changes and what is kept, with counts
    And cancelling changes nothing, and anything other than CLEAR does not execute
    And managers and HR partners cannot preview or run it
    And it is refused while any review year is locked

  @P0 @automated @destructive
  Scenario: RESET-002 clear calibration restores source ratings and keeps evidence, exclusions and locks
    Given the disposable QA fixture has a known calibration baseline
    When the administrator confirms Clear calibrated data with CLEAR
    Then every review year's calibrated ratings return to the imported source ratings, and rationales and reasons are cleared
    And Workforce and PDP evidence, review years, accounts, mappings, saved views, team access, review-exclusion decisions and calibration locks remain
    And history keeps earlier entries, gains a reversal for each restored record, and the action is audited

  @P0 @automated @destructive
  Scenario: RESET-003 reset data removes imported data and keeps accounts, settings and mappings
    Given the disposable QA fixture has known Workforce, PDP, decision, saved view and grant counts
    When the administrator confirms Reset data with RESET and restarts the QA application
    Then imported records, review years, calibration decisions and history, saved views and team access are removed as previewed
    And sign-in accounts, roles, activation, calibration locks, administrator access, published settings and identity mappings remain
    And sample data does not silently reseed, and the reset is audited

  @P0 @manual @destructive
  Scenario: RESET-004 retained identity mappings reconnect only when the same employees are uploaded again
    Given Reset data has been confirmed on the disposable QA fixture
    When a retained account or mapped identity signs in before any new upload
    Then they see no employee data
    And after the same employees are uploaded again, their account links and mappings work without administrator action

  @P0 @manual @destructive
  Scenario: RESET-005 a stale preview is refused
    Given an administrator has opened a Clear or Reset preview
    When another person changes calibration data before the confirmation
    Then the confirmation is refused, fresh counts are shown, and nothing changes until the new preview is confirmed
