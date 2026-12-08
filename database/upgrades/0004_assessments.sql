-- CalibrationApp database upgrade 0004 (from 0003).
-- Generated from backend/migrations/versions/0004_assessments.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM '0003' THEN
        RAISE EXCEPTION '0004_assessments.sql needs version 0003, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

-- Running upgrade 0003 -> 0004

ALTER TABLE employees ALTER COLUMN tenure_years DROP NOT NULL;

ALTER TABLE employees ALTER COLUMN age DROP NOT NULL;

ALTER TABLE employees ALTER COLUMN gender DROP NOT NULL;

ALTER TABLE employees ALTER COLUMN rating_overall_last_year DROP NOT NULL;

ALTER TABLE employees ADD COLUMN active BOOLEAN DEFAULT true NOT NULL;

CREATE INDEX ix_employees_active ON employees (active);

ALTER TABLE review_cycles ADD COLUMN previous_cycle_id VARCHAR(36);

ALTER TABLE review_cycles ADD CONSTRAINT fk_previous_cycle FOREIGN KEY(previous_cycle_id) REFERENCES review_cycles (id);

ALTER TABLE calibration_sessions ADD COLUMN cycle_id VARCHAR(36);

ALTER TABLE calibration_sessions ADD CONSTRAINT fk_calibration_sessions_cycle FOREIGN KEY(cycle_id) REFERENCES review_cycles (id);

ALTER TABLE calibration_events ADD COLUMN cycle_id VARCHAR(36);

ALTER TABLE calibration_events ADD CONSTRAINT fk_calibration_events_cycle FOREIGN KEY(cycle_id) REFERENCES review_cycles (id);

CREATE TABLE app_data_state (
    id SERIAL NOT NULL,
    active_cycle_id VARCHAR(36),
    revision INTEGER NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(active_cycle_id) REFERENCES review_cycles (id)
);

INSERT INTO app_data_state (id, revision) VALUES (1, 0);

CREATE TABLE workforce_snapshots (
    employee_id VARCHAR(32) NOT NULL,
    data JSON NOT NULL,
    batch_id VARCHAR(36) NOT NULL,
    PRIMARY KEY (employee_id),
    FOREIGN KEY(employee_id) REFERENCES employees (employee_id),
    FOREIGN KEY(batch_id) REFERENCES import_batches (id)
);

CREATE TABLE employee_assessments (
    id VARCHAR(36) NOT NULL,
    employee_id VARCHAR(32) NOT NULL,
    cycle_id VARCHAR(36) NOT NULL,
    source JSON NOT NULL,
    calibrated_rating INTEGER,
    rationale TEXT NOT NULL,
    moderated BOOLEAN NOT NULL,
    review_required BOOLEAN NOT NULL,
    batch_id VARCHAR(36) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_assessment_cycle UNIQUE (employee_id, cycle_id),
    FOREIGN KEY(employee_id) REFERENCES employees (employee_id),
    FOREIGN KEY(cycle_id) REFERENCES review_cycles (id),
    FOREIGN KEY(batch_id) REFERENCES import_batches (id)
);

CREATE INDEX ix_employee_assessments_employee_id ON employee_assessments (employee_id);

CREATE INDEX ix_employee_assessments_cycle_id ON employee_assessments (cycle_id);

CREATE TABLE staged_imports (
    batch_id VARCHAR(36) NOT NULL,
    fingerprint VARCHAR(64) NOT NULL,
    data JSON,
    baseline_revision INTEGER NOT NULL,
    PRIMARY KEY (batch_id),
    FOREIGN KEY(batch_id) REFERENCES import_batches (id),
    UNIQUE (fingerprint)
);

UPDATE alembic_version SET version_num='0004' WHERE alembic_version.version_num = '0003';

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
