-- CalibrationApp database upgrade 0008 (from 0007).
-- Generated from backend/migrations/versions/0008_import_runs.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM '0007' THEN
        RAISE EXCEPTION '0008_import_runs.sql needs version 0007, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

-- Running upgrade 0007 -> 0008

CREATE TABLE import_runs (
    id VARCHAR(36) NOT NULL,
    fingerprint VARCHAR(64) NOT NULL,
    actor_id VARCHAR(36) NOT NULL,
    status VARCHAR(20) NOT NULL,
    baseline_revision INTEGER NOT NULL,
    summary JSON NOT NULL,
    data JSON,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (fingerprint)
);

UPDATE alembic_version SET version_num='0008' WHERE alembic_version.version_num = '0007';

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
