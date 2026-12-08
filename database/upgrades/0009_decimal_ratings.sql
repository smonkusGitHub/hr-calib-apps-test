-- CalibrationApp database upgrade 0009 (from 0008).
-- Generated from backend/migrations/versions/0009_decimal_ratings.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM '0008' THEN
        RAISE EXCEPTION '0009_decimal_ratings.sql needs version 0008, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

-- Running upgrade 0008 -> 0009

ALTER TABLE employees ALTER COLUMN rating_overall_current TYPE FLOAT;

ALTER TABLE employees ALTER COLUMN rating_overall_calibrated TYPE FLOAT;

ALTER TABLE employees ALTER COLUMN rating_overall_last_year TYPE FLOAT;

ALTER TABLE employees ALTER COLUMN rating_values TYPE FLOAT;

ALTER TABLE employees ALTER COLUMN rating_team_leadership TYPE FLOAT;

ALTER TABLE objectives ALTER COLUMN rating TYPE FLOAT;

ALTER TABLE calibration_events ALTER COLUMN from_rating TYPE FLOAT;

ALTER TABLE calibration_events ALTER COLUMN to_rating TYPE FLOAT;

ALTER TABLE employee_assessments ALTER COLUMN calibrated_rating TYPE FLOAT;

UPDATE alembic_version SET version_num='0009' WHERE alembic_version.version_num = '0008';

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
