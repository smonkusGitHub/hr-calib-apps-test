-- CalibrationApp database upgrade 0010 (from 0009).
-- Generated from backend/migrations/versions/0010_review_enhancements.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM '0009' THEN
        RAISE EXCEPTION '0010_review_enhancements.sql needs version 0009, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

-- Running upgrade 0009 -> 0010

CREATE TABLE review_decisions (
    cycle_id VARCHAR(36) NOT NULL,
    employee_id VARCHAR(32) NOT NULL,
    excluded BOOLEAN,
    exclusion_reason VARCHAR(40) NOT NULL,
    rationale_reason VARCHAR(60) NOT NULL,
    PRIMARY KEY (cycle_id, employee_id),
    FOREIGN KEY(cycle_id) REFERENCES review_cycles (id),
    FOREIGN KEY(employee_id) REFERENCES employees (employee_id)
);

CREATE TABLE published_content (
    key VARCHAR(30) NOT NULL,
    data JSON NOT NULL,
    revision INTEGER NOT NULL,
    PRIMARY KEY (key)
);

UPDATE alembic_version SET version_num='0010' WHERE alembic_version.version_num = '0009';

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
