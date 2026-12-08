@fictional-data
Feature: Employee Details
  User-facing acceptance criteria for the CPA calibration application.

  @P1 @automated
  Scenario: VIEW-001 compact view and expanded employee details remain usable across selections
    Given a manager is on Calibrate
    When the manager selects Simple view and Show more then selects another employee and chooses name ordering
    Then cards use the compact view
    And employee profile details stay expanded
    And the selected arrangement is shown

  @P0 @manual
  Scenario: VIEW-002 score surface separates overall leader and weighted self values
    Given a fixture has overall 5 and leader calculated 3.25 and independently calculated self weighted 4.25
    When the moderator opens Summary
    Then the three values remain distinct
    And the main overall is 5 until calibrated
    And Development is excluded from the self-weighted calculation

  @P1 @manual
  Scenario: VIEW-003 calibrated score replaces the primary overall metric
    Given an employee has source overall 5 and a calibrated score of 3
    When the moderator opens Summary
    Then the main metric is clearly labelled Calibrated and shows 3
    And original 5 and variance minus 2 remain visible
    And leader and self weighted values are unchanged

  @P0 @manual
  Scenario: VIEW-004 historical toggle shows read-only previous-year evidence
    Given an employee has a previous-year rating and comments distinct from this year
    When the user switches TY to LY and moves through PDP sections
    Then previous-year scores and comments are shown in the same layout
    And rating editing is unavailable
    And switching back restores this-year evidence

  @P1 @manual
  Scenario: VIEW-005 employees without a prior rating have no misleading year switch
    Given an employee has no previous-year rating
    When the moderator selects the employee after viewing another employee in LY mode
    Then the year toggle is hidden
    And the selected employee opens in current-year mode without carrying over another employee evidence

  @P1 @manual
  Scenario: VIEW-006 PDP sections remain usable in a narrow drawer
    Given the drawer is at its smallest supported width
    When the user selects Summary and Performance and Values and Team / Leadership and Development and Mid-year
    Then all sections are reachable without a horizontal tab scrollbar
    And long comments wrap
    And content is not clipped or replaced by a different section

  @P1 @manual
  Scenario: VIEW-007 movement label updates only with valid comparison history
    Given one employee has a prior rating and another has none
    When the moderator changes the current score and opens each summary
    Then the history-bearing employee shows the correct movement for the calibrated score
    And the employee without history has no misleading movement badge

  @P1 @automated
  Scenario: VIEW-008 goal weights display as percentages using the recorded weight unit
    Given a PDP was imported with goal weights of 12.5 percent
    When the user opens an employee's details at normal browser zoom and selects Performance
    Then each goal shows "12.5% weighting"
    And no goal weight is shown as a fraction such as "0.125%"
    And the weighting is unchanged after a browser refresh

  @P1 @manual
  Scenario: VIEW-009 unchanged movement is a compact blue "=" status badge
    Given an employee's rounded current rating equals their rounded prior-year rating
    When the user views their employee card on Calibrate, Dashboard and the hover summary
    Then the card shows a compact blue "=" badge instead of the words "No change"
    And hovering the badge shows a tooltip beginning "No change"
    And a screen reader announces "No change"
    And employees whose rating rose or fell still show the green up or orange down indicator with the amount

  @P1 @manual
  Scenario: VIEW-010 goal self ratings are visible without expanding
    Given an employee's goals have manager and self ratings
    When the user opens the Performance section
    Then each goal header shows the manager rating with a subtle self rating beside it
    And the summary label reads Self rating, not Self weighting
    And expanding a goal still shows the full evidence
