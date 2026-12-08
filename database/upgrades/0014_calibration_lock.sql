-- CalibrationApp database upgrade 0014 (from 0013).
-- Generated from backend/migrations/versions/0014_calibration_lock.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM '0013' THEN
        RAISE EXCEPTION '0014_calibration_lock.sql needs version 0013, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

-- Running upgrade 0013 -> 0014

ALTER TABLE app_users ADD COLUMN calibration_locked BOOLEAN DEFAULT false NOT NULL;

UPDATE alembic_version SET version_num='0014' WHERE alembic_version.version_num = '0013';

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
