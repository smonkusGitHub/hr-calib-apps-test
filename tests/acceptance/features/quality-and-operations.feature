@fictional-data
Feature: Quality And Operations
  User-facing acceptance criteria for the CPA calibration application.

  @P1 @manual
  Scenario: QUAL-001 keyboard and assistive labels support critical workflows
    Given the tester uses keyboard navigation and an approved screen reader
    When the tester signs in and filters and selects an employee and changes a rating using Edit rating
    Then focus is visible and logical
    And controls have meaningful labels
    And no mouse drag is required for calibration
    And Escape dismisses popovers without a focus trap

  @P1 @manual
  Scenario: QUAL-002 zoom and long content do not obscure actions
    Given the fixture includes long names and comments and the viewport is tested at 1280 pixels and 200 percent zoom
    When the tester opens filters and details and report options and configuration
    Then essential actions remain reachable
    And popovers are not clipped
    And text wraps without overlapping score controls

  @P1 @manual
  Scenario: QUAL-003 network errors and empty states explain recovery
    Given the tester has an empty result set and can simulate an offline request
    When the tester opens details or filters or chart benchmarks while requests fail
    Then loading and empty and error states are distinguishable
    And retry works
    And another employee evidence is not shown as the selected record

  @P1 @manual @company @decision-required
  Scenario: QUAL-004 agreed volume and response targets are measured
    Given IT has agreed representative population size and concurrent users and response targets
    When the test team measures sign-in and board and drawer and import and report latency under that load
    Then results record percentiles and environment and failures against the agreed targets
    And no performance pass is declared without an agreed threshold

  @P0 @manual @company
  Scenario: OPS-001 company startup fails closed on unsafe settings
    Given a disposable company deployment is configured with SQLite or simulated login or missing Entra settings or unverified database TLS
    When IT attempts to start each invalid configuration
    Then startup fails without serving employee data
    And logs are actionable and omit credentials
    And a valid approved configuration starts successfully

  @P0 @manual @company
  Scenario: OPS-002 private ingress and corporate identity are verified in IT infrastructure
    Given IT has provisioned the approved private Azure endpoint and DNS and identity controls
    When testers attempt access from approved corporate routes and an unapproved external route
    Then approved users can reach the application
    And unapproved network access is denied
    And the result is supported by actual network evidence

  @P0 @manual @company
  Scenario: OPS-003 backup restoration preserves decisions and scope
    Given a fictional dataset with known calibration history has been backed up in the approved QA environment
    When IT restores it into a separate isolated instance
    Then employee scores and rationale and history and grants reconcile to the backup
    And measured recovery meets agreed objectives
    And production is not overwritten

  @P0 @manual @company @decision-required
  Scenario: OPS-004 retention export handling and operational alerts have named owners
    Given HR and IT have approved retention and deletion and incident procedures
    When the team rehearses expiry and export handling and a sanitized security alert
    Then the agreed owner receives the alert
    And retained data follows policy
    And no secrets or raw narratives appear in infrastructure logs

  @P0 @manual @company
  Scenario: OPS-005 assessment results identify the tested release
    Given assessment results are available for a candidate commit
    When the release owner records the assessment outcome
    Then results identify the candidate and assessment scope
    And any follow-up work is recorded
    And incomplete checks are distinguishable from completed results
