@fictional-data
Feature: Access
  User-facing acceptance criteria for the CPA calibration application.

  @P1 @automated
  Scenario: AUTH-001 leader guide gates first access
    Given a new manager has not acknowledged the leader guide
    When the manager opens the workspace
    Then work modules remain locked until the guide is acknowledged

  @P0 @automated
  Scenario: AUTH-002 manager sees descendants but cannot request own or other-team records
    Given a manager has four descendants and a separate department exists
    When the manager opens Calibrate and requests their own and another team member directly
    Then only the four descendants appear
    And direct own-record and outside-team requests are denied

  @P0 @manual
  Scenario: AUTH-003 HR sees only explicitly granted teams
    Given an HR partner has a Finance grant but no Member Services grant
    When the partner searches lists and charts and opens employee details
    Then Finance descendants are available
    And own record and Member Services details are unavailable

  @P0 @manual @company
  Scenario: AUTH-004 uninvited and revoked accounts cannot enter
    Given an account is uninvited or has just been revoked
    When the account signs in or refreshes an existing workspace
    Then no employee data is returned
    And a clear access message replaces stale content

  @P0 @manual @company
  Scenario: AUTH-005 company sign-in enforces approved assignments and MFA
    Given approved and unapproved corporate test identities are available
    When each identity attempts sign-in under the approved Entra policy
    Then only invited active application accounts enter
    And required MFA is enforced
    And an uninvited or revoked account is denied by the application

  @P0 @manual @company
  Scenario: AUTH-006 expired sessions fail safely
    Given a manager has an open drawer and an expired or invalid token
    When the manager reads another record or saves a rating
    Then the request is denied without broader fallback
    And the user is prompted to sign in and unsaved work is clearly identified

  @P0 @manual
  Scenario: AUTH-007 shared links do not grant employee access
    Given a manager receives a link from a broader-scope administrator
    When the manager opens the link or changes the employee identifier
    Then the manager remains limited to their existing scope
    And no out-of-scope comments or identifiers appear

  @P0 @manual
  Scenario: AUTH-008 read-only participants cannot moderate
    Given an HR grant or session membership permits viewing without calibration
    When the participant opens a record and attempts a direct update
    Then evidence is readable in scope
    And rating and rationale updates are denied

  @P1 @manual @company
  Scenario: AUTH-009 compact account list can be searched by name, employee ID or email
    Given an administrator opens Configure and Access with many accounts
    When the administrator views the Accounts list
    Then each account is one row showing name, role and status, an Access count, a Proxies count, and Edit and Deactivate actions
    And the Entra Object ID, email and access description appear only in the edit view
    When the administrator searches by part of a name, an employee ID or an email address
    Then only matching accounts from the complete list are shown with a matching count
    And a search with no matches says no accounts match
    And the administrator still cannot deactivate their own account or change their own role

  @P0 @manual @company
  Scenario: AUTH-010 default manager access is off until enabled and never overrides explicit access
    Given DEFAULT_MANAGER_ACCESS is false
    When an active employee with an imported Entra identity but no account signs in
    Then they are told an administrator must grant access
    Given DEFAULT_MANAGER_ACCESS is true
    When the same employee signs in with Microsoft
    Then they see only their reporting descendants, never their own record
    And Access lists them with a Default label
    And an employee without an imported identity, or who is no longer current, sees no employee data
    And a deactivated account stays revoked after signing in again
    And explicit administrator and HR partner accounts keep their roles and proxies

  @P0 @manual
  Scenario: AUTH-011 proxy teams and the manager-proxy perspective never widen access
    Given an administrator gives a manager a view-only proxy to another manager's team and later allows calibration
    When the manager opens View settings
    Then Manager proxy lists only their own team and their assigned proxy teams
    When they choose the proxied manager
    Then calibration shows only that manager's complete descendant team, and they can narrow it further with filters
    And view-only proxies cannot change ratings, while calibration proxies can
    And changes are recorded under the signed-in manager, never the proxied manager
    And Access counts each visible employee once when proxy teams overlap

  @P1 @manual @company
  Scenario: AUTH-012 Access is one condensed surface
    Given an administrator opens Configure and Access
    Then role and proxy management happen from an account's Edit view
    And Add account is a compact action that opens a short form
    And Import identity mappings opens in a dialog from the Accounts surface
    And all proxy assignments are listed in one collapsible table that keeps change and remove

  @P0 @automated
  Scenario: AUTH-013 administrators remove redundant deactivated account records
    Given an account has been deactivated in Configure and Access
    When an administrator chooses Remove and types REMOVE to confirm
    Then the account record, its proxies and its saved-view memberships are removed and the action is audited
    And calibration history keeps the recorded name and employee-to-Entra mappings are kept
    And active accounts, the administrator's own account and accounts owning active saved views cannot be removed
    And if default manager access is on and the person is still mapped and current, the administrator is warned beforehand
    And that person gets a new default manager account at their next sign-in

  @P0 @automated
  Scenario: AUTH-014 administrators lock and unlock a manager's calibration
    Given an administrator locks calibration for a manager or HR partner in Configure and Access
    When that person signs in
    Then they can still view authorised records, filter, and export reports and PDFs
    And every change to ratings, rationale, rationale reasons, review eligibility and reverts is refused by the server
    And the lock overrides calibration rights from their own team, proxy grants and saved views
    And they see a clear notice explaining the lock, while their saved-view settings stay available
    And the lock and unlock are audited, survive sign-in, identity imports and default access, and are separate from deactivation
    And administrators cannot be locked, and a locked account cannot be made an administrator until unlocked

  @P0 @automated
  Scenario: AUTH-015 administrators manage calibration locks in Configure and Lock access
    Given the eligible population is every current employee with reports plus every manager and HR partner account
    When an administrator opens Configure and Lock access
    Then each person appears in a compact row with name, employee ID and a Calibration locked checkbox, and nobody is locked by default
    And search and paging cover the complete eligible population, and listing never creates accounts or applies locks
    And checking or unchecking a box saves immediately with feedback, and a failed save restores the box
    And selection checkboxes never change permissions, and Lock selected and Unlock selected report the actual outcome for each person
    And Lock all managers locks only eligible Manager-role people on every page, after showing its organisation-wide scope and count and asking for confirmation
    And Lock all managers leaves HR partner and administrator accounts unchanged, while HR partners can still be locked individually or by selection
    And people without an identity mapping, and administrators, are shown with an explanation and cannot be locked
    And the Access screen and its account editing are unchanged

  @P0 @manual
  Scenario: AUTH-016 a mapped manager locked before first sign-in signs in locked
    Given a current manager has an imported Entra identity mapping but has never signed in
    When an administrator locks them in Lock access
    Then a normal default manager account is created already locked, and the action is audited
    And at their first sign-in they can view, filter and export but cannot change calibrations
    And the account still follows the default access rules, and unlocking leaves it in place, unlocked
    And locking all managers is a one-off action: managers provisioned later start unlocked
