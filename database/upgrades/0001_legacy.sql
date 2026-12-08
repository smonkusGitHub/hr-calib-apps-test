-- CalibrationApp database upgrade 0001 (from an empty database).
-- Generated from backend/migrations/versions/0001_legacy.py by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run as the Entra administrator group in the application database. See database/README.md.

BEGIN;

-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM NULL THEN
        RAISE EXCEPTION '0001_legacy.sql needs an empty database, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;

CREATE TABLE alembic_version (
    version_num VARCHAR(32) NOT NULL,
    CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);

-- Running upgrade  -> 0001

DO $$ BEGIN IF to_regclass('employees') IS NOT NULL OR to_regclass('objectives') IS NOT NULL OR to_regclass('calibration_events') IS NOT NULL THEN RAISE EXCEPTION 'Tables already exist; adopting a legacy database needs an online migration'; END IF; END $$;

CREATE TABLE employees (
    employee_id VARCHAR(32) NOT NULL,
    employee_name VARCHAR(120) NOT NULL,
    position_title VARCHAR(160) NOT NULL,
    position_level VARCHAR(32) NOT NULL,
    department VARCHAR(80) NOT NULL,
    reports_to VARCHAR(120) NOT NULL,
    dotted_line_to VARCHAR(120),
    employment_status VARCHAR(32) NOT NULL,
    tenure_years FLOAT NOT NULL,
    age INTEGER NOT NULL,
    gender VARCHAR(32) NOT NULL,
    rating_overall_current INTEGER,
    rating_overall_calibrated INTEGER,
    rating_overall_last_year INTEGER NOT NULL,
    overall_summary_comments TEXT,
    rating_values INTEGER,
    comments_values TEXT,
    rating_team_leadership INTEGER,
    comments_team_leadership TEXT,
    rationale TEXT NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (employee_id)
);

CREATE INDEX ix_employees_department ON employees (department);

CREATE INDEX ix_employees_reports_to ON employees (reports_to);

CREATE TABLE objectives (
    id SERIAL NOT NULL,
    employee_id VARCHAR(32) NOT NULL,
    sort_order INTEGER NOT NULL,
    objective_name VARCHAR(200) NOT NULL,
    rating INTEGER,
    comments TEXT,
    PRIMARY KEY (id),
    CONSTRAINT uq_objective_order UNIQUE (employee_id, sort_order),
    FOREIGN KEY(employee_id) REFERENCES employees (employee_id)
);

CREATE INDEX ix_objectives_employee_id ON objectives (employee_id);

CREATE TABLE calibration_events (
    id SERIAL NOT NULL,
    employee_id VARCHAR(32) NOT NULL,
    from_rating INTEGER,
    to_rating INTEGER,
    rationale TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(employee_id) REFERENCES employees (employee_id)
);

CREATE INDEX ix_calibration_events_employee_id ON calibration_events (employee_id);

INSERT INTO alembic_version (version_num) VALUES ('0001') RETURNING alembic_version.version_num;

-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO "id-app-hr-calib-prod-ae-01";
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM "id-app-hr-calib-prod-ae-01";

COMMIT;
