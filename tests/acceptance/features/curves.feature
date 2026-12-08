@fictional-data
Feature: Curves
  User-facing acceptance criteria for the CPA calibration application.

  @P1 @automated
  Scenario: CHART-001 curve measures and collapsed benchmark sections are available
    Given an authorised manager has opened Calibrate
    When the manager opens Curve and switches Percentage to Ratings and back
    Then the chart renders without a browser error
    And Your team and Organisation sections initially remain collapsed

  @P0 @manual
  Scenario: CHART-002 percentage and count values reconcile to a hand-counted fixture
    Given the fixture has five rated employees with ratings 1 and 2 and 3 and 4 and 5
    When the user displays the curve in Percentage and Ratings modes and hovers each point
    Then each percentage is 20 percent and each count is 1
    And tooltip and axis units agree
    And missing and excluded people are outside the rated denominator

  @P0 @manual
  Scenario: CHART-003 leader and self decimal scores use the shared rating category rule
    Given the fixture includes leader and self scores of 1.49 and 2.45 and 2.5 and 3.73 and 4.5
    When the user enables Leader curve and Self curve
    Then the scores group as 1 and 2 and 3 and 4 and 5 respectively
    And stored decimal scores remain unchanged

  @P1 @manual
  Scenario: CHART-004 current and last-year curves have distinguishable keys
    Given both years contain overall and leader and self scores
    When the user enables LY with each selected measure
    Then current-year lines are solid and LY lines dotted
    And legend samples and tooltip names distinguish the years for every measure

  @P1 @manual
  Scenario: CHART-005 team breakdowns use meaningful configured categories
    Given the organisation has departments and tenure and approved age bands
    When the user changes Your team category
    Then only meaningful grouped categories are offered
    And name and ID are absent
    And configured bands classify boundary values consistently

  @P0 @manual
  Scenario: CHART-006 organisation benchmarks reveal aggregates only
    Given an outside department has five rated employees and another has four
    When a manager selects organisation benchmarks while applying an own-team filter
    Then the five-person whole-group benchmark is available independently of the team filter
    And the four-person group is suppressed
    And no outside employee names or IDs or comments appear in UI or responses

  @P0 @manual
  Scenario: CHART-007 calibration updates chart counts and target context
    Given a known employee is included in the current filtered population
    When the moderator moves that employee from rating 5 to 3 then opens Curve
    Then the calibrated bucket counts update by minus 1 and plus 1
    And the submitted overall curve remains unchanged
    And eligible totals and target counts reconcile
