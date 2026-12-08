@fictional-data
Feature: Dashboard And Movements
  User-facing acceptance criteria for the CPA calibration application.

  @P1 @manual
  Scenario: DASH-001 stacked bars support organisational categories and share or count
    Given the QA population includes multiple departments and functions and levels
    When the user selects each available category and toggles share and count
    Then bars show the selected groups with correct labels and totals
    And percentages use each eligible rated group
    And no removed donut chart occupies the layout

  @P0 @manual
  Scenario: DASH-002 manager level rollups count all descendants once
    Given a hierarchy has a CEO and level-one managers and nested managers
    When the user selects successive manager aggregation levels
    Then each level bar includes the selected manager branch descendants according to the agreed partition
    And no person is counted twice
    And direct-report counts are not substituted for branch totals

  @P1 @manual
  Scenario: DASH-003 CEO and ELT are a separate level-zero view
    Given the hierarchy includes CEO and executives and lower-level employees
    When the user selects CEO and ELT then a deeper manager level
    Then the executive view has one combined bar
    And an unexplained outside-selected-level bar does not reappear in deeper levels

  @P0 @manual
  Scenario: MOVE-001 all movement transitions use the approved definitions
    Given the movement oracle in DATA_AND_ORACLES.md is loaded
    When the user opens Dashboard Movement and drills into each category
    Then every rated employee appears exactly once in the matching oracle category
    And labels and About definitions agree

  @P0 @manual
  Scenario: MOVE-002 missing history is grouped by current rating and no rating remains visible
    Given employees have no prior rating and current scores 2 or 3 or 4 and other employees are missing or excluded
    When the user opens Movement
    Then current 2 is Underperforming and current 3 is Consistently performing and current 4 is Emerging performer with history caveats
    And missing and excluded employees appear in No Rating

  @P1 @manual
  Scenario: MOVE-003 movement detail lists show position title and level
    Given a movement category contains multiple positions and levels
    When the user opens its employee list
    Then each row shows employee name and position title and level
    And totals match the chart
    And selecting a person does not bypass scope

  @P1 @manual
  Scenario: DASH-004 Dashboard defaults and the rating movement surface
    Given the user opens Dashboard
    Then the rating distribution by share is grouped by Function by default
    And the rating movement versus last year header has no Improved badge or report icon
    And opening a movement bar's list still offers its report action

  @P1 @manual
  Scenario: CHART-008 Count option and tooltips with both measures
    Given the user opens Curve
    Then the measure toggle offers Percentage and Count
    And every point tooltip shows the count and the percentage, matching benchmark curves

  @P0 @automated
  Scenario: DASH-005 PDP completion status beneath a full-width rating distribution
    Given the user opens the Dashboard Overview for a review year, view and filters
    Then the rating distribution is full width, with PDP completion status, Calibration health and Moderation activity beneath it
    And PDP completion counts everyone in that scope, including missing ratings and review exclusions, and labels that total
    And self rating completion uses the calculated weighted self rating, and official overall completion uses the reviewer's original overall rating whether or not it was moderated
    And the distribution count uses the same rule as the chart, so valid unmoderated appraisals are included
    And everyone excluded is counted once, review exclusion (by reason) before missing rating, and included plus excluded equals the total
    And each figure's names are collapsed until opened, open the normal employee panel, and never change the filters
