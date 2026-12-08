-- CalibrationApp database upgrade 0005 (from 0004).
-- Generated from backend/migrations/versions/0005_exclusion_choices.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM '0004' THEN
        RAISE EXCEPTION '0005_exclusion_choices.sql needs version 0004, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

-- Running upgrade 0004 -> 0005

CREATE TABLE session_exclusion_choices (
    session_id VARCHAR(36) NOT NULL,
    employee_id VARCHAR(32) NOT NULL,
    hide_self BOOLEAN NOT NULL,
    team_employee_ids JSON NOT NULL,
    PRIMARY KEY (session_id, employee_id),
    FOREIGN KEY(session_id) REFERENCES calibration_sessions (id),
    FOREIGN KEY(employee_id) REFERENCES employees (employee_id)
);

DO $$ BEGIN IF EXISTS (SELECT 1 FROM session_exclusions) THEN RAISE EXCEPTION 'session_exclusions has rows; run this migration online to recover exclusion choices'; END IF; END $$;

UPDATE alembic_version SET version_num='0005' WHERE alembic_version.version_num = '0004';

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
