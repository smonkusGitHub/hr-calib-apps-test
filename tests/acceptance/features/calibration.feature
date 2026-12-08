@fictional-data
Feature: Calibration
  User-facing acceptance criteria for the CPA calibration application.

  @P0 @automated
  Scenario: CAL-001 rating and rationale survive a fresh browser load
    Given a manager can calibrate an employee
    When the manager sets rating 5 and saves a rationale then reloads and reopens the employee
    Then the saved rating and exact rationale remain
    And the employee card visibly indicates a calibrated change

  @P0 @automated
  Scenario: CAL-002 later moderation retains both actors and rationales in history
    Given a manager has saved a rating and rationale
    When an administrator saves a different rating with a new rationale
    Then the latest score is displayed
    And history retains both actors and both rationales in order without overwriting the earlier decision

  @P1 @automated
  Scenario: CAL-003 dragging moves the selected employee to the top of the destination
    Given a manager is arranging employees by Recent moves
    When the manager drags an employee into a different rating category
    Then the changed employee appears first in the destination
    And the persisted score matches that category

  @P1 @manual
  Scenario: CAL-004 auto text uses the selected calibrated score
    Given the manager changes a rating from 5 to 3
    When the manager selects a downward-calibration reason
    Then the rationale includes rating 3 automatically
    And the manager can expand the text and save it
    And no unrelated employee text is reused

  @P1 @manual
  Scenario: CAL-005 custom rationale edits are not silently overwritten
    Given a manager has expanded an auto-text rationale with specific evidence
    When the manager changes the selected reason or switches employees
    Then custom evidence is not silently replaced or attached to a different employee
    And save and error states are clear

  @P0 @manual
  Scenario: CAL-006 failed saves do not claim successful persistence
    Given a manager is editing an authorised rating or rationale
    When the connection fails during saving
    Then an actionable error is shown
    And the UI does not claim the change was saved
    And a subsequent reload reflects the actual stored state

  @P0 @manual
  Scenario: CAL-007 undo restores source score while retaining attributable history
    Given an employee has a saved calibration and rationale
    When the authorised user chooses Undo
    Then the active score returns to the submitted score
    And calibrated highlighting updates
    And history records the reversal and preserves the previous explanation

  @P1 @manual
  Scenario: CAL-008 missing-data moderation has an explicit rationale
    Given an in-scope employee has no submitted rating
    When the moderator assigns a rating and selects No rating provided auto text
    Then the score is saved as a moderation decision
    And the rationale clearly states that no source rating was supplied
    And the missing source is not fabricated

  @P0 @manual
  Scenario: CAL-009 new-in-role or leave category preserves evidence
    Given an employee has existing PDP evidence and a current score
    When the moderator moves the employee into New in role / LOA / other then restores a rating
    Then evidence is retained throughout
    And exclusion affects eligible rating totals
    And restoration and rating assignment occur together without partial state

  @P0 @manual
  Scenario: CAL-010 locked cycles reject all moderation paths
    Given an administrator has locked a review year
    When a manager attempts drag and drop and Edit rating and a direct update
    Then all writes are rejected consistently
    And existing scores and rationales remain intact
    And read-only status is clear

  @P0 @manual @decision-required
  Scenario: CAL-011 concurrent moderators do not lose changes without notice
    Given two moderators open the same employee before either saves
    When each moderator saves a different decision
    Then the agreed concurrency policy is enforced and visible
    And no accepted rationale disappears from history
    And the test team records whether latest-write or conflict behaviour is approved
