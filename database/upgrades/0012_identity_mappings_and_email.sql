-- CalibrationApp database upgrade 0012 (from 0011).
-- Generated from backend/migrations/versions/0012_identity_mappings_and_email.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM '0011' THEN
        RAISE EXCEPTION '0012_identity_mappings_and_email.sql needs version 0011, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

-- Running upgrade 0011 -> 0012

ALTER TABLE employees ADD COLUMN email VARCHAR(254);

UPDATE employees SET email = s.data->>'email' FROM workforce_snapshots s WHERE s.employee_id = employees.employee_id AND length(trim(s.data->>'email')) BETWEEN 1 AND 254;

CREATE TABLE employee_identities (
    employee_id VARCHAR(32) NOT NULL,
    tenant_id VARCHAR(36) NOT NULL,
    object_id VARCHAR(36) NOT NULL,
    updated_by VARCHAR(36),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (employee_id),
    CONSTRAINT uq_employee_identity_object UNIQUE (tenant_id, object_id),
    FOREIGN KEY(employee_id) REFERENCES employees (employee_id)
);

UPDATE alembic_version SET version_num='0012' WHERE alembic_version.version_num = '0011';

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
