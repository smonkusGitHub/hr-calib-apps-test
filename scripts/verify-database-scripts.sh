#!/usr/bin/env bash
# Prove database/upgrades/*.sql works on a real PostgreSQL and builds exactly the schema the
# online Alembic migrations build. CI only: it starts the runner's preinstalled PostgreSQL and
# creates throwaway databases. Never point it at a shared server.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
scripts=("$root"/database/upgrades/*.sql)
app_role="id-app-hr-calib-prod-ae-01"

command -v pg_dump >/dev/null || { echo "::error::PostgreSQL client tools are not installed on this runner"; exit 1; }
sudo systemctl start postgresql.service
password="$(openssl rand -hex 16)"
sudo -u postgres psql -X -q -v ON_ERROR_STOP=1 \
  -c "ALTER ROLE postgres PASSWORD '$password'" \
  -c "CREATE ROLE \"$app_role\" NOLOGIN" \
  -c "CREATE DATABASE scripts_db" -c "CREATE DATABASE online_db" -c "CREATE DATABASE order_db"
export PGHOST=localhost PGUSER=postgres PGPASSWORD="$password"
run() { psql -X -q -v ON_ERROR_STOP=1 -d "$1" -f "$2" >/dev/null; }

echo "Scripts refuse to run out of order"
if run order_db "${scripts[1]}"; then echo "::error::${scripts[1]##*/} ran on an empty database"; exit 1; fi
[ -z "$(psql -X -tA -d order_db -c "SELECT to_regclass('app_users')")" ] || { echo "::error::refused script left changes"; exit 1; }

echo "Apply every script in order"
for script in "${scripts[@]}"; do run scripts_db "$script"; done

echo "Scripts refuse to run twice"
if run scripts_db "${scripts[-1]}"; then echo "::error::${scripts[-1]##*/} ran twice"; exit 1; fi

echo "Online migrations on a second database"
(cd "$root" && DATABASE_URL="postgresql+psycopg2://postgres:${password}@localhost:5432/online_db" \
  PYTHONPATH=backend python -m alembic -c backend/alembic.ini upgrade head)

echo "Both databases have the same schema and seed rows"
schema() { pg_dump --schema-only --no-owner --no-privileges -d "$1" | grep -vE '^(--|\\(un)?restrict |$)'; }
diff -u <(schema online_db) <(schema scripts_db)
rows() { psql -X -tA -d "$1" -c "SELECT version_num FROM alembic_version" -c "SELECT id, revision FROM app_data_state"; }
diff -u <(rows online_db) <(rows scripts_db)

echo "The app identity can read and write data but not change the schema or the version marker"
privileges=$(psql -X -tA -d scripts_db -c "SELECT
  has_table_privilege('$app_role', 'employees', 'SELECT,INSERT,UPDATE,DELETE'),
  has_table_privilege('$app_role', 'access_audit', 'INSERT'),
  has_sequence_privilege('$app_role', 'access_audit_id_seq', 'USAGE'),
  has_table_privilege('$app_role', 'alembic_version', 'SELECT'),
  has_table_privilege('$app_role', 'alembic_version', 'UPDATE'),
  has_table_privilege('$app_role', 'employees', 'TRUNCATE'),
  has_schema_privilege('$app_role', 'public', 'CREATE')")
[ "$privileges" = "t|t|t|t|f|f|f" ] || { echo "::error::unexpected app privileges: $privileges"; exit 1; }

echo "The administrator's schema check (database/verify-schema.sql) reports every row OK"
checks=$(psql -X -tA -v ON_ERROR_STOP=1 -d scripts_db -f "$root/database/verify-schema.sql")
echo "$checks"
[ "$(grep -c '|OK$' <<<"$checks")" -eq "$(wc -l <<<"$checks")" ] || { echo "::error::verify-schema.sql reported CHECK rows"; exit 1; }
# An empty database must never look healthy: the query errors (no alembic_version) or shows CHECK rows.
if empty=$(psql -X -tA -v ON_ERROR_STOP=1 -d order_db -f "$root/database/verify-schema.sql" 2>/dev/null) \
   && ! grep -qv '|OK$' <<<"$empty"; then
  echo "::error::verify-schema.sql reported an empty database as healthy"; exit 1
fi

echo "first-administrator.sql: refuses placeholders, creates one administrator, then refuses to run again"
first_admin="$root/database/first-administrator.sql"
if run order_db "$first_admin" 2>/dev/null; then echo "::error::first-administrator.sql ran before the upgrade scripts"; exit 1; fi
if run scripts_db "$first_admin" 2>/dev/null; then echo "::error::first-administrator.sql ran with the placeholder ID"; exit 1; fi
object_id="0E8F4B2A-1C3D-4E5F-8A9B-0C1D2E3F4A5B"  # invented; upper case to prove it's stored as the app compares it
sed "s/PASTE-ENTRA-OBJECT-ID-HERE/$object_id/" "$first_admin" > "$RUNNER_TEMP/first-administrator.sql"
run scripts_db "$RUNNER_TEMP/first-administrator.sql"
admins=$(psql -X -tA -d scripts_db -c "SELECT role, active, tenant_id, object_id, length(id) FROM app_users")
[ "$admins" = "administrator|t|8d38bb39-597f-45b8-8be9-24005692c305|${object_id,,}|36" ] || {
  echo "::error::unexpected first administrator: $admins"; exit 1; }
if run scripts_db "$RUNNER_TEMP/first-administrator.sql" 2>/dev/null; then echo "::error::first-administrator.sql ran twice"; exit 1; fi
[ "$(psql -X -tA -d scripts_db -c 'SELECT count(*) FROM app_users')" = "1" ] || { echo "::error::second run added a user"; exit 1; }

echo "The app's startup schema check accepts the scripted database"
(cd "$root" && DATABASE_URL="postgresql+psycopg2://postgres:${password}@localhost:5432/scripts_db" \
  PYTHONPATH=backend python -m app.schema_check)
echo "Database upgrade scripts verified on PostgreSQL $(psql -X -tA -d scripts_db -c 'SHOW server_version')"
