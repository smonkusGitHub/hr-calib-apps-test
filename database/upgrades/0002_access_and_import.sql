-- CalibrationApp database upgrade 0002 (from 0001).
-- Generated from backend/migrations/versions/0002_access_and_import.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM '0001' THEN
        RAISE EXCEPTION '0002_access_and_import.sql needs version 0001, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

-- Running upgrade 0001 -> 0002

ALTER TABLE employees ADD COLUMN manager_employee_id VARCHAR(32);

CREATE INDEX ix_employees_manager_employee_id ON employees (manager_employee_id);

ALTER TABLE calibration_events ADD COLUMN actor_id VARCHAR(36);

ALTER TABLE calibration_events ADD COLUMN session_id VARCHAR(36);

CREATE TABLE app_users (
    id VARCHAR(36) NOT NULL,
    tenant_id VARCHAR(36) NOT NULL,
    object_id VARCHAR(36) NOT NULL,
    employee_id VARCHAR(32),
    role VARCHAR(20) NOT NULL,
    active BOOLEAN NOT NULL,
    invited_by VARCHAR(36),
    PRIMARY KEY (id),
    CONSTRAINT uq_user_identity UNIQUE (tenant_id, object_id),
    FOREIGN KEY(employee_id) REFERENCES employees (employee_id)
);

CREATE TABLE team_grants (
    id SERIAL NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    manager_employee_id VARCHAR(32) NOT NULL,
    can_calibrate BOOLEAN NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_team_grant UNIQUE (user_id, manager_employee_id),
    FOREIGN KEY(user_id) REFERENCES app_users (id),
    FOREIGN KEY(manager_employee_id) REFERENCES employees (employee_id)
);

CREATE TABLE calibration_sessions (
    id VARCHAR(36) NOT NULL,
    name VARCHAR(120) NOT NULL,
    manager_employee_id VARCHAR(32) NOT NULL,
    owner_id VARCHAR(36) NOT NULL,
    active BOOLEAN NOT NULL,
    revision INTEGER NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(manager_employee_id) REFERENCES employees (employee_id),
    FOREIGN KEY(owner_id) REFERENCES app_users (id)
);

CREATE TABLE session_members (
    id SERIAL NOT NULL,
    session_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    can_manage BOOLEAN NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_session_member UNIQUE (session_id, user_id),
    FOREIGN KEY(session_id) REFERENCES calibration_sessions (id),
    FOREIGN KEY(user_id) REFERENCES app_users (id)
);

CREATE TABLE session_exclusions (
    id SERIAL NOT NULL,
    session_id VARCHAR(36) NOT NULL,
    employee_id VARCHAR(32) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_session_exclusion UNIQUE (session_id, employee_id),
    FOREIGN KEY(session_id) REFERENCES calibration_sessions (id),
    FOREIGN KEY(employee_id) REFERENCES employees (employee_id)
);

CREATE TABLE access_audit (
    id SERIAL NOT NULL,
    actor_id VARCHAR(36) NOT NULL,
    action VARCHAR(40) NOT NULL,
    target_id VARCHAR(80) NOT NULL,
    detail JSON NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE review_cycles (
    id VARCHAR(36) NOT NULL,
    name VARCHAR(100) NOT NULL,
    locked BOOLEAN NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (name)
);

CREATE TABLE import_batches (
    id VARCHAR(36) NOT NULL,
    cycle_id VARCHAR(36) NOT NULL,
    source VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL,
    workforce_sha256 VARCHAR(64) NOT NULL,
    pdp_sha256 VARCHAR(64) NOT NULL,
    actor_id VARCHAR(36) NOT NULL,
    summary JSON NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(cycle_id) REFERENCES review_cycles (id)
);

UPDATE alembic_version SET version_num='0002' WHERE alembic_version.version_num = '0001';

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
