# Database entity-relationship diagram

Schema as it stands after `database/upgrades/0012_identity_mappings_and_email.sql`
(Alembic head `0012`). `alembic_version` is omitted. `published_content`
(key, data, revision) is standalone and has no relationships.

- **Solid lines** are real foreign-key constraints in the database.
- **Dotted lines** are logical links the application relies on but the database
  does **not** enforce (plain `VARCHAR` columns, no FK constraint).

The schema is split into an overview plus one detailed diagram per area so each
stays readable in the Markdown preview. In the detail diagrams, a table shown
as a name-only box is described in full in another section.

## 1. Overview (tables and relationships only)

```mermaid
erDiagram
    direction LR
    employees ||--o{ objectives : ""
    employees ||--o| employee_identities : ""
    employees ||--o| prototype_assessments : ""
    employees |o--o{ app_users : ""
    employees ||--o{ team_grants : ""
    app_users ||--o{ team_grants : ""

    review_cycles ||--o{ employee_assessments : ""
    employees ||--o{ employee_assessments : ""
    review_cycles ||--o{ review_decisions : ""
    employees ||--o{ review_decisions : ""
    review_cycles |o--o{ app_data_state : ""
    review_cycles |o--o{ calibration_events : ""
    employees ||--o{ calibration_events : ""

    review_cycles ||--o{ import_batches : ""
    import_batches ||--o| staged_imports : ""
    import_batches ||--o{ employee_assessments : ""
    import_batches ||--o{ workforce_snapshots : ""
    import_batches ||--o{ cycle_workforce_snapshots : ""
    employees ||--o| workforce_snapshots : ""
    employees ||--o{ cycle_workforce_snapshots : ""
    review_cycles ||--o{ cycle_workforce_snapshots : ""

    employees ||--o{ calibration_sessions : ""
    app_users ||--o{ calibration_sessions : ""
    review_cycles |o--o{ calibration_sessions : ""
    calibration_sessions ||--o{ session_members : ""
    app_users ||--o{ session_members : ""
    calibration_sessions ||--o{ session_exclusions : ""
    employees ||--o{ session_exclusions : ""
    calibration_sessions ||--o{ session_exclusion_choices : ""
    employees ||--o{ session_exclusion_choices : ""

    app_users ||..o{ access_audit : ""
    app_users ||..o{ import_runs : ""
```

## 2. Employees and access control

```mermaid
erDiagram
    employees {
        varchar employee_id PK
        varchar employee_name
        varchar email "0012"
        varchar position_title
        varchar position_level
        varchar department
        varchar reports_to "free text"
        varchar dotted_line_to
        varchar manager_employee_id "no FK"
        varchar employment_status
        float tenure_years
        int age
        varchar gender
        float rating_overall_current
        float rating_overall_calibrated
        float rating_overall_last_year
        text overall_summary_comments
        float rating_values
        text comments_values
        float rating_team_leadership
        text comments_team_leadership
        text rationale
        bool active
        timestamptz updated_at
    }
    objectives {
        serial id PK
        varchar employee_id FK
        int sort_order "UK with employee_id"
        varchar objective_name
        float rating
        text comments
    }
    prototype_assessments {
        varchar employee_id PK, FK
        json data
    }
    employee_identities {
        varchar employee_id PK, FK
        varchar tenant_id "UK with object_id"
        varchar object_id
        varchar updated_by "app_users.id, no FK"
        timestamptz updated_at
    }
    app_users {
        varchar id PK
        varchar tenant_id "UK with object_id"
        varchar object_id
        varchar employee_id FK
        varchar role
        bool active
        varchar invited_by "no FK"
    }
    team_grants {
        serial id PK
        varchar user_id FK "UK with manager_employee_id"
        varchar manager_employee_id FK
        bool can_calibrate
    }
    access_audit {
        serial id PK
        varchar actor_id "app_users.id, no FK"
        varchar action
        varchar target_id
        json detail
        timestamptz created_at
    }

    employees ||--o{ objectives : "has"
    employees ||--o| prototype_assessments : "has"
    employees ||--o| employee_identities : "mapped to Entra"
    employees |o--o{ app_users : "linked user"
    employees ||--o{ team_grants : "team root"
    app_users ||--o{ team_grants : "granted"

    employees |o..o{ employees : "manager_employee_id"
    app_users |o..o{ app_users : "invited_by"
    app_users ||..o{ access_audit : "actor_id"
    app_users |o..o{ employee_identities : "updated_by"
```

## 3. Review cycles, assessments and rating history

```mermaid
erDiagram
    review_cycles {
        varchar id PK
        varchar name UK
        bool locked
        varchar previous_cycle_id FK
        json target_distribution
    }
    app_data_state {
        serial id PK
        varchar active_cycle_id FK
        int revision
    }
    employee_assessments {
        varchar id PK
        varchar employee_id FK "UK with cycle_id"
        varchar cycle_id FK
        json source
        float calibrated_rating
        text rationale
        bool moderated
        bool review_required
        varchar batch_id FK
    }
    review_decisions {
        varchar cycle_id PK, FK
        varchar employee_id PK, FK
        bool excluded
        varchar exclusion_reason
        varchar rationale_reason
    }
    calibration_events {
        serial id PK
        varchar employee_id FK
        varchar cycle_id FK
        float from_rating
        float to_rating
        text rationale
        varchar actor_id "app_users.id, no FK"
        varchar session_id "no FK"
        timestamptz created_at
    }

    review_cycles |o--o{ review_cycles : "previous cycle"
    review_cycles |o--o{ app_data_state : "active cycle"
    review_cycles ||--o{ employee_assessments : "contains"
    review_cycles ||--o{ review_decisions : "contains"
    review_cycles |o--o{ calibration_events : "in cycle"
    employees ||--o{ employee_assessments : "assessed in"
    employees ||--o{ review_decisions : "decided in"
    employees ||--o{ calibration_events : "rating changes"
    import_batches ||--o{ employee_assessments : "loaded"

    app_users |o..o{ calibration_events : "actor_id"
    calibration_sessions |o..o{ calibration_events : "session_id"
```

## 4. Imports

```mermaid
erDiagram
    import_batches {
        varchar id PK
        varchar cycle_id FK
        varchar source
        varchar status
        varchar workforce_sha256
        varchar pdp_sha256
        varchar actor_id "app_users.id, no FK"
        json summary
        timestamptz created_at
    }
    staged_imports {
        varchar batch_id PK, FK
        varchar fingerprint UK
        json data
        int baseline_revision
    }
    import_runs {
        varchar id PK
        varchar fingerprint UK
        varchar actor_id "app_users.id, no FK"
        varchar status
        int baseline_revision
        json summary
        json data
        timestamptz created_at
    }
    workforce_snapshots {
        varchar employee_id PK, FK
        json data
        varchar batch_id FK
    }
    cycle_workforce_snapshots {
        varchar cycle_id PK, FK
        varchar employee_id PK, FK
        json data
        varchar batch_id FK
    }

    review_cycles ||--o{ import_batches : "imported into"
    import_batches ||--o| staged_imports : "staged as"
    import_batches ||--o{ workforce_snapshots : "loaded"
    import_batches ||--o{ cycle_workforce_snapshots : "loaded"
    import_batches ||--o{ employee_assessments : "loaded"
    employees ||--o| workforce_snapshots : "latest snapshot"
    employees ||--o{ cycle_workforce_snapshots : "snapshot per cycle"
    review_cycles ||--o{ cycle_workforce_snapshots : "contains"

    app_users ||..o{ import_batches : "actor_id"
    app_users ||..o{ import_runs : "actor_id"
```

## 5. Calibration sessions

```mermaid
erDiagram
    calibration_sessions {
        varchar id PK
        varchar name
        varchar manager_employee_id FK
        varchar owner_id FK
        varchar cycle_id FK
        bool active
        int revision
    }
    session_members {
        serial id PK
        varchar session_id FK "UK with user_id"
        varchar user_id FK
        bool can_manage
    }
    session_exclusions {
        serial id PK
        varchar session_id FK "UK with employee_id"
        varchar employee_id FK
    }
    session_exclusion_choices {
        varchar session_id PK, FK
        varchar employee_id PK, FK
        bool hide_self
        json team_employee_ids
    }

    employees ||--o{ calibration_sessions : "team root"
    app_users ||--o{ calibration_sessions : "owns"
    review_cycles |o--o{ calibration_sessions : "scoped to"
    calibration_sessions ||--o{ session_members : "has"
    app_users ||--o{ session_members : "member of"
    calibration_sessions ||--o{ session_exclusions : "has"
    employees ||--o{ session_exclusions : "excluded"
    calibration_sessions ||--o{ session_exclusion_choices : "has"
    employees ||--o{ session_exclusion_choices : "choice for"
    calibration_sessions |o..o{ calibration_events : "session_id"
```

## Observations

- **Unenforced references.** `employees.manager_employee_id` (the reporting
  hierarchy that drives access scoping), `calibration_events.actor_id` /
  `session_id`, `access_audit.actor_id`, `import_batches.actor_id`,
  `import_runs.actor_id`, `app_users.invited_by` and
  `employee_identities.updated_by` have no FK constraints, so the database will
  accept dangling IDs. Audit rows outliving users may be intentional; the
  manager hierarchy probably deserves a deliberate decision.
- **Superseded tables still present.** `session_exclusions` (replaced by
  `session_exclusion_choices` in 0005) and `workforce_snapshots` (replaced by
  `cycle_workforce_snapshots` in 0006) are guarded to be empty but never
  dropped; `workforce_snapshots` is still read by 0012's email backfill.
- **Legacy rating columns on `employees`.** Per-cycle ratings now live in
  `employee_assessments`, but the original rating/comment columns on
  `employees` from 0001 remain.
- **`prototype_assessments`** exists in the production schema although
  prototype mode must be unreachable in company mode.
- **Two Entra identity stores.** `app_users (tenant_id, object_id)` and
  `employee_identities (tenant_id, object_id)` both hold Entra identities and
  are linked only by matching values (used by `DEFAULT_MANAGER_ACCESS`).
