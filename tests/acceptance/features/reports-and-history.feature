@fictional-data
Feature: Reports And History
  User-facing acceptance criteria for the CPA calibration application.

  @P0 @manual
  Scenario: REP-001 default report contains score and calibration rationale without PDP detail
    Given the filtered population includes a calibrated employee with a saved rationale
    When the user opens Download report with default selections
    Then the report contains the selected score summary and calibrated rationale
    And optional PDP comments and goals are absent until chosen

  @P0 @manual
  Scenario: REP-002 selected report sections match preview print and PDF
    Given an employee has distinct overall and performance and development and values and team comments
    When the user selects only overall summary and Development then previews and exports
    Then only the selected detail sections appear consistently
    And omitted narrative is not present in the exported document text

  @P0 @manual
  Scenario: REP-003 reports respect authorisation and session exclusions
    Given a manager uses a session with one hidden employee and other-team employees exist
    When the manager exports and prints the report
    Then only authorised non-hidden session employees are included
    And no broader organisation details are embedded in the output

  @P0 @manual
  Scenario: HIST-001 history records readable authorship and retained explanations
    Given two different moderators have changed the same employee
    When the user expands history beside the rationale
    Then both changes show actor and role and date and from-to scores and their explanations
    And the latest attribution remains a condensed row

  @P1 @manual
  Scenario: HIST-002 administrator activity supports meaningful inspection
    Given the fictional review site has imports and rating and rationale events
    When the administrator searches and filters and sorts Activity and opens a row
    Then the detail explains the action using employee names and review year
    And technical keys do not replace the user-facing explanation
    And ordering and filters are consistent

  @P0 @manual @company @blocked-audit
  Scenario: HIST-003 company administrators can access the agreed organisation audit path
    Given company mode disables all prototype functions
    When the administrator attempts the supported organisation activity workflow
    Then the agreed audit UI or operational retrieval path works without enabling prototype mode
    And manager access remains denied

  @P0 @manual
  Scenario: REP-004 report scores show their description using the shared rating category rule
    Given employees with scores 3.49, 3.73, 4.5, 2.1 and 4
    When the user previews, prints and downloads the briefing
    Then the scores read "3.49 – Performing", "3.73 – Advancing", "4.5 – Role modelling", "2.1 – Varying" and "4 – Advancing"
    And the words "source score" do not appear
    And selecting Overall self rating adds each person's self rating with its description

  @P0 @automated
  Scenario: REP-005 Moderation changes table and CSV include the raw self and calculated leader scores and open cleanly in Excel
    Given moderated employees, one without an original rating, one without scores and one with an accented name
    When the user opens Moderation changes and exports the CSV
    Then Overall self rating and then Calculated leader rating appear immediately before Original in the table and the CSV
    And both show the raw numeric score to at most 2 decimal places, with no description, category or float tails
    And missing scores show "—" in the table and an empty cell in the CSV
    And Excel shows missing ratings as "—" rather than "â€”"
    And international names and comments are unchanged

  @P0 @automated
  Scenario: REP-006 Curve and complete Dashboard PDFs
    Given the user has applied filters, a saved view or a proxy perspective
    When they download the Curve PDF and the Dashboard PDF
    Then each PDF states the review year, view, filters and included and excluded counts on every page
    And the Dashboard PDF contains Overview, Movement and Performers whichever tab is open
    And charts include their legends and labels, and tables continue across pages without clipping
    And only the authorised, filtered population appears

  @P1 @manual
  Scenario: REP-007 Activity offers optional detail columns
    Given an administrator opens Activity
    When they choose Columns and add rationale, previous and new rating, rating change, review year, reason, role or exclusion reason
    Then those columns appear beside Time, Account, Action and Employee, with a dash where an entry has no such detail
    And each added column can be sorted and filtered, and the choice is remembered in that browser
