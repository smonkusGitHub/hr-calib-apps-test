-- CalibrationApp database upgrade 0006 (from 0005).
-- Generated from backend/migrations/versions/0006_cycle_workforce.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM '0005' THEN
        RAISE EXCEPTION '0006_cycle_workforce.sql needs version 0005, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

-- Running upgrade 0005 -> 0006

CREATE TABLE cycle_workforce_snapshots (
    cycle_id VARCHAR(36) NOT NULL,
    employee_id VARCHAR(32) NOT NULL,
    data JSON NOT NULL,
    batch_id VARCHAR(36) NOT NULL,
    PRIMARY KEY (cycle_id, employee_id),
    FOREIGN KEY(cycle_id) REFERENCES review_cycles (id),
    FOREIGN KEY(employee_id) REFERENCES employees (employee_id),
    FOREIGN KEY(batch_id) REFERENCES import_batches (id)
);

DO $$ BEGIN IF EXISTS (SELECT 1 FROM workforce_snapshots) THEN RAISE EXCEPTION 'workforce_snapshots has rows; run this migration online to keep review Workforce snapshots'; END IF; END $$;

UPDATE alembic_version SET version_num='0006' WHERE alembic_version.version_num = '0005';

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
