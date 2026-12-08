"""Generate the production database upgrade scripts that an administrator runs by hand.

CPA's private runners may not connect to the production database, so the deployment pipeline
doesn't migrate. Each Alembic migration becomes one SQL file in database/upgrades/:

    python scripts/generate-database-scripts.py           # write or refresh the files
    python scripts/generate-database-scripts.py --check   # fail if the files are out of date (CI)

Every file runs in one transaction, stops unless the database is at the previous version, and
ends by granting the app identity data access (not schema changes). It also writes
database/verify-schema.sql, a read-only check to run afterwards. See database/README.md.
"""
from __future__ import annotations

import argparse
import io
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
OUTPUT = ROOT / "database" / "upgrades"
VERIFY = ROOT / "database" / "verify-schema.sql"
APP_ROLE = "id-app-hr-calib-prod-ae-01"


def _isolate_settings() -> None:
    # Offline generation never connects. Pin harmless settings so a developer's .env or shell
    # (for example a company profile or a real DATABASE_URL) can't change or block the output.
    os.environ.update(DATABASE_URL="sqlite://", DEPLOYMENT_PROFILE="development", DATABASE_AUTH="password")
    if str(BACKEND) not in sys.path:
        sys.path.insert(0, str(BACKEND))


def _guard(previous: str | None, name: str) -> str:
    expected = "NULL" if previous is None else f"'{previous}'"
    needs = "an empty database" if previous is None else f"version {previous}"
    return f"""-- Stop unless the database is at the version this script upgrades from.
DO $$
DECLARE current_version text;
BEGIN
    IF to_regclass('alembic_version') IS NOT NULL THEN
        SELECT string_agg(version_num, ',') INTO current_version FROM alembic_version;
    END IF;
    IF current_version IS DISTINCT FROM {expected} THEN
        RAISE EXCEPTION '{name} needs {needs}, but this database is at %. Run the scripts in order.',
            coalesce(current_version, 'no version (empty database)');
    END IF;
END $$;
"""


def _grants() -> str:
    role = f'"{APP_ROLE}"'
    return f"""-- The app identity reads and writes data. It can't change the schema or the version marker.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {role};
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO {role};
REVOKE INSERT, UPDATE, DELETE ON alembic_version FROM {role};
"""


def render_scripts() -> dict[str, str]:
    """Return {file name: SQL} for every migration, oldest first."""
    _isolate_settings()
    from alembic import command
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    ini = str(BACKEND / "alembic.ini")
    revisions = list(reversed(list(ScriptDirectory.from_config(Config(ini)).walk_revisions())))
    scripts: dict[str, str] = {}
    for revision in revisions:
        previous = revision.down_revision
        if isinstance(previous, tuple):
            raise ValueError(f"Migration {revision.revision} merges branches; write its script by hand")
        buffer = io.StringIO()
        command.upgrade(Config(ini, output_buffer=buffer), f"{previous}:{revision.revision}" if previous else revision.revision, sql=True)
        source = Path(revision.path)
        name = f"{source.stem}.sql"
        header = (f"-- CalibrationApp database upgrade {revision.revision}"
                  f" (from {previous or 'an empty database'}).\n"
                  f"-- Generated from backend/migrations/versions/{source.name} by scripts/generate-database-scripts.py."
                  " Don't edit by hand.\n"
                  "-- Run as the Entra administrator group in the application database. See database/README.md.\n")
        body = "\n".join(line.rstrip() for line in buffer.getvalue().strip().splitlines())
        scripts[name] = f"{header}\nBEGIN;\n\n{_guard(previous, name)}\n{body}\n\n{_grants()}\nCOMMIT;\n"
    return scripts


def render_verify(head: str) -> str:
    """A read-only query an administrator runs after upgrading: one row per check, all should say OK.

    Expected tables and column counts come from the app's models, which the migration tests
    prove match what the migrations build.
    """
    _isolate_settings()
    from app import models  # noqa: F401: register tables
    from app.database import Base

    tables = {table.name: len(table.columns) for table in Base.metadata.sorted_tables}
    tables["alembic_version"] = 1
    data_tables = len(tables) - 1
    values = ",\n".join(f"    ('{name}', {columns})" for name, columns in sorted(tables.items()))
    role = APP_ROLE
    # By OID, not name: PostgreSQL may evaluate the privilege test before the schema filter, and a
    # bare catalog name (for example information_schema's "collations") can't be resolved.
    writable = ("(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace"
                " WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'alembic_version'"
                " AND has_table_privilege(app.role, c.oid, 'SELECT,INSERT,UPDATE,DELETE'))")
    return f"""-- CalibrationApp schema check for database version {head}. Read-only: it changes nothing.
-- Generated by scripts/generate-database-scripts.py. Don't edit by hand.
-- Run in the application database after the upgrade scripts. Every row's result should be OK;
-- rows that need attention sort first and say CHECK. See database/README.md.
WITH expected(table_name, columns) AS (
  VALUES
{values}
),
actual AS (
  SELECT table_name::text, count(*)::int AS columns
  FROM information_schema.columns WHERE table_schema = 'public' GROUP BY table_name
),
app AS (SELECT '{role}'::text AS role)
-- Each table exists with the expected number of columns, and there are no unexpected tables
SELECT 'table ' || coalesce(e.table_name, a.table_name) AS check_name,
       'columns expected ' || coalesce(e.columns::text, '-') || ', found ' || coalesce(a.columns::text, 'MISSING') AS detail,
       CASE WHEN e.columns = a.columns THEN 'OK' ELSE 'CHECK' END AS result
FROM expected e FULL JOIN actual a ON a.table_name = e.table_name
UNION ALL
SELECT 'total tables', '{len(tables)} expected, found ' || count(*), CASE WHEN count(*) = {len(tables)} THEN 'OK' ELSE 'CHECK' END
FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
UNION ALL
SELECT 'database version', 'expected {head}, found ' || coalesce(string_agg(version_num, ','), 'none'),
       CASE WHEN string_agg(version_num, ',') = '{head}' THEN 'OK' ELSE 'CHECK' END FROM alembic_version
UNION ALL
SELECT 'app_data_state seed row', 'expected 1 row (id 1), found ' || count(*),
       CASE WHEN count(*) = 1 AND min(id) = 1 THEN 'OK' ELSE 'CHECK' END FROM app_data_state
UNION ALL
-- The app identity reads and writes data, but can't change the schema or the version marker
SELECT 'app can read/write all tables', {writable} || ' of {data_tables} tables',
       CASE WHEN {writable} = {data_tables} THEN 'OK' ELSE 'CHECK' END
FROM app
UNION ALL
SELECT 'app can read version, not change it',
       'select=' || has_table_privilege(app.role, 'alembic_version', 'SELECT') || ', update=' || has_table_privilege(app.role, 'alembic_version', 'UPDATE'),
       CASE WHEN has_table_privilege(app.role, 'alembic_version', 'SELECT')
             AND NOT has_table_privilege(app.role, 'alembic_version', 'UPDATE') THEN 'OK' ELSE 'CHECK' END
FROM app
UNION ALL
SELECT 'app cannot create tables', 'create on schema public=' || has_schema_privilege(app.role, 'public', 'CREATE'),
       CASE WHEN NOT has_schema_privilege(app.role, 'public', 'CREATE') THEN 'OK' ELSE 'CHECK' END
FROM app
ORDER BY result DESC, check_name;
"""


def render_all() -> dict[Path, str]:
    """Every generated file: the upgrade scripts plus the post-upgrade schema check."""
    scripts = render_scripts()
    outputs = {OUTPUT / name: text for name, text in scripts.items()}
    outputs[VERIFY] = render_verify(next(reversed(scripts))[:4])
    return outputs


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="fail if the generated files are out of date")
    args = parser.parse_args(argv)
    outputs = render_all()
    existing = set(OUTPUT.glob("*.sql")) if OUTPUT.is_dir() else set()

    def shown(path: Path) -> str:
        return f"database/{path.relative_to(OUTPUT.parent).as_posix()}"

    stale = sorted((path for path, text in outputs.items()
                    if not path.is_file() or path.read_text(encoding="utf-8").replace("\r\n", "\n") != text),
                   key=lambda path: path.name)
    extra = sorted(existing - set(outputs))
    if args.check:
        for path in stale:
            print(f"Out of date: {shown(path)}", file=sys.stderr)
        for path in extra:
            print(f"No migration for: {shown(path)}", file=sys.stderr)
        if stale or extra:
            print("Run: python scripts/generate-database-scripts.py", file=sys.stderr)
            return 1
        print(f"{len(outputs) - 1} database upgrade scripts and the schema check are current")
        return 0
    if extra:
        print(f"Remove scripts with no migration: {', '.join(path.name for path in extra)}", file=sys.stderr)
        return 1
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for path in stale:
        path.write_text(outputs[path], encoding="utf-8", newline="\n")
        print(f"Wrote {shown(path)}")
    if not stale:
        print(f"{len(outputs) - 1} database upgrade scripts and the schema check are current")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
