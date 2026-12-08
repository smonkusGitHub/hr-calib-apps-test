@fictional-data
Feature: Filters And Sessions
  User-facing acceptance criteria for the CPA calibration application.

  @P0 @manual
  Scenario: FLT-001 search and multi-condition filters use the visible authorised population
    Given a manager can see multiple departments and position levels in the QA fixture
    When the manager searches by name or title or ID and combines two filters
    Then matching authorised employees and corresponding charts are shown
    And filters combine as indicated
    And clearing returns the original authorised scope

  @P1 @manual
  Scenario: FLT-002 filter values and operators are usable without clipped menus
    Given a filter field has many long values
    When the user searches values with the keyboard and selects several options
    Then the list remains within the viewport with readable labels and visible selections
    And Escape dismisses the menu and focus returns predictably

  @P1 @manual
  Scenario: FLT-003 date and numeric boundaries are applied exactly
    Given employees fall immediately before and on the selected date and numeric boundaries
    When the user applies inclusive date and numeric range filters
    Then the boundary employees match the displayed operator
    And the visible filter chips describe the applied criteria

  @P0 @manual
  Scenario: SES-001 session hiding removes records from all presentation outputs
    Given a facilitator creates a session containing an employee with a distinctive rating
    When the facilitator hides that employee and participants view boards and charts and reports and direct detail requests
    Then the employee and their evidence and contribution to totals are absent from presentation outputs
    And the facilitator can manage the hiding in preparation

  @P0 @manual
  Scenario: SES-002 session membership never expands personal permissions
    Given a session spans more people than one participant may normally view
    When the participant opens the session and requests out-of-scope records directly
    Then the participant sees only the intersection of personal permission and session scope
    And the session link grants no extra employee access

  @P0 @manual
  Scenario: SES-003 removing a grant clears an already-open workspace
    Given an HR user is viewing a granted team in one browser
    When an administrator revokes that team grant in another browser
    Then the user is denied further reads and writes
    And stale content is cleared according to the refresh policy
    And no fallback to organisation-wide data occurs

  @P0 @manual
  Scenario: FLT-004 Manager plus descendants filter and the agreed filter order
    Given a manager whose team has three reporting levels
    When they open Filters
    Then the first filters are Depth from CEO, Function, Department, Position level, Manager plus descendants, Manager, Location and Overall reviewer rating, and the rest are alphabetical
    And Dotted line manager is not offered
    When they choose a manager in Manager plus descendants
    Then everyone below that manager at every level is shown, and nobody outside their authorised scope
    And hovering the roles visible and excluded counts explains both counts, the exclusion reasons, and that access restrictions are separate

  @P1 @automated
  Scenario: FLT-005 Direct report and descendants grouping in Calibration comparison and Dashboard
    Given a manager with two direct reports who each lead a team
    When the manager groups Calibration comparison by direct report and descendants
    Then each direct report heads one column containing them and everyone below them at every level
    And there is no Comparison-only manager selection; View settings and filters decide which teams appear
    And the Dashboard "Direct report and descendants" grouping shows the same columns
    And an administrator without an employee mapping sees the top of the hierarchy, or a chosen proxy perspective
    And Gender and Location are also available as groupings
    And session-hidden people stay hidden in every group

  @P0 @automated
  Scenario: FLT-006 peer proxy managers combine their direct-report columns
    Given an HR partner holds proxy grants for two peer managers A and B
    And A leads A1 and A2 while B leads B1 and B2
    When the HR partner groups Comparison by direct report and descendants for all authorised teams
    Then A1, A2, B1 and B2 appear as four columns, each with their complete descendant population
    And no authorised team is placed in "Outside the selected team"
    And overlapping grants never show a person or count twice
    And the HR partner's own record never appears

  @P0 @automated
  Scenario: FLT-007 a direct report hidden in View settings keeps their Comparison column
    Given a saved view hides a manager's direct report
    When the manager groups Comparison by direct report and descendants in that view
    Then the hidden direct report's name still heads a column with everyone below them
    And their own pill, rating and evidence are absent and their values are left out of the column figures
    And the grouping never reveals anyone outside the authorised scope

  @P1 @automated
  Scenario: FLT-008 OLT filter offers All, OLT and Not OLT
    Given the latest Workforce extract has an OLT column where 1 marks an OLT member
    When the user adds the OLT field in the standard Filters panel and chooses OLT or Not OLT, or removes it for All
    Then only that population is shown in Calibrate, Comparison, Curve, Dashboard and reports
    And the applied choice appears as a standard active-filter chip, and there is no separate OLT control
    And the flag applies to the individual only, never to the people who report to them
    And the flag grants no access: people outside the authorised scope stay hidden

  @P0 @automated
  Scenario: FLT-009 saved-view Self and Team exclusions keep the reporting structure
    Given a saved view for a manager's team, with direct-report managers selected in View settings
    When Self only is checked for a selected person
    Then that person's own record, pill, rating and appraisal evidence are hidden and their authorised descendants remain
    And Team only hides their descendants and keeps them, both hide everyone, and neither hides nobody by that rule
    And the descendants still show their real manager in Reports to and are found by the manager proxy and Manager plus descendants filters, even when every direct report has Self hidden
    And Comparison keeps the hidden person's named column without their own values in its figures
    And clearing one rule never reveals someone still hidden by another, and nobody outside the authorised scope appears

  @P0 @automated
  Scenario: FLT-010 managers and HR partners choose any manager inside their authorised trees
    Given an HR partner holds a grant for a root manager with managers several levels below
    When they search the Manager proxy or the new session's Manager menu
    Then the root and every descendant manager are offered once each, with All my authorised teams kept
    And choosing one narrows the view to that manager's team and descendants, and a session saved for them reopens with the same team
    And a leader hidden with Self in a saved view stays selectable, with their descendants still connected
    And managers outside the authorised trees are not offered and are refused by the server
    And own-record exclusion, view-only grants and calibration locks still apply
