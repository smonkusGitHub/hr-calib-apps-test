-- CalibrationApp database upgrade 0015 (from 0014).
-- Generated from backend/migrations/versions/0015_detach_employee_links.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM '0014' THEN
        RAISE EXCEPTION '0015_detach_employee_links.sql needs version 0014, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

-- Running upgrade 0014 -> 0015

ALTER TABLE employee_identities DROP CONSTRAINT employee_identities_employee_id_fkey;

ALTER TABLE app_users DROP CONSTRAINT app_users_employee_id_fkey;

UPDATE alembic_version SET version_num='0015' WHERE alembic_version.version_num = '0014';

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
