# Production database upgrades (manual)

CPA's GitHub runners may not connect to the production database, so the deployment pipeline doesn't change the database. A database administrator applies the schema upgrade by hand with the SQL scripts in [`upgrades/`](upgrades/). The pipeline pauses until that's done.

| | |
| --- | --- |
| Server | `psql-hr-calib-prod-ae-01.postgres.database.azure.com` |
| Database | `psqldb-hr-calib-prod-ae-01` |
| Connect as | The Entra administrator group **`sqlaccess-psql-hr-calib-prod-ae-01`** (the group name is the user name). Always use the group so that it keeps owning the tables. |
| App identity | `id-app-hr-calib-prod-ae-01` (must already exist; see "PostgreSQL roles" in [AZURE_COMPANY_DEPLOYMENT.md](../AZURE_COMPANY_DEPLOYMENT.md)) |

## Do I need to run anything for this deployment?

Only when the release adds a new script. Most releases don't change the database.

1. The **Deploy production** run's summary says which version the release needs, for example **0010**.
2. Check the database's version: `SELECT version_num FROM alembic_version;`
   - The same number: nothing to run. Approve **production-database**.
   - A lower number: run the scripts after that number, in order.
   - `relation "alembic_version" does not exist`: the database is empty (first deployment). Run every script, starting with `0001`.

If the database is behind, the app won't start: its startup check stops it rather than run against the wrong schema.

## How the scripts protect the database

- Each script is **one transaction**. If any statement fails, nothing in that script is applied.
- Each script first **checks the database is at the previous version** and refuses to run otherwise. Running a script twice, or out of order, does nothing.
- Scripts only add or alter tables. They don't delete data.
- Each script ends by giving `id-app-hr-calib-prod-ae-01` read and write access to the data. The app can't change tables or the version marker.
- Before a script that alters existing tables, confirm the server's point-in-time restore is available (it's on by default for Azure Database for PostgreSQL) and note the time.

## Steps

You need the Azure CLI, `psql` 16 or later, and a network path to the server on port 5432 (for example a jump host in the landing zone).

1. Get the scripts for the release being deployed: download the **database-upgrade-scripts** artifact from the Deploy production run, or use this folder at the commit being deployed.
2. In PowerShell, from the folder that contains `upgrades\`:

```powershell
az login   # as yourself; you must be a member of sqlaccess-psql-hr-calib-prod-ae-01

$env:PGHOST        = "psql-hr-calib-prod-ae-01.postgres.database.azure.com"
$env:PGDATABASE    = "psqldb-hr-calib-prod-ae-01"
$env:PGUSER        = "sqlaccess-psql-hr-calib-prod-ae-01"   # the group name, not your email
$env:PGSSLMODE     = "verify-full"
$env:PGSSLROOTCERT = "system"
$env:PGPASSWORD    = az account get-access-token --resource-type oss-rdbms --query accessToken -o tsv

# 1. Current version (an error that alembic_version doesn't exist means an empty database)
psql -X -c "SELECT version_num FROM alembic_version;"

# 2. Run the newer scripts in order. Set $current to the version shown above, or leave 0000 for an empty database.
$current = "0000"
Get-ChildItem .\upgrades\*.sql | Sort-Object Name |
  Where-Object { $_.Name.Substring(0, 4) -gt $current } |
  ForEach-Object {
    Write-Host "Running $($_.Name)"
    psql -X -q -v ON_ERROR_STOP=1 -f $_.FullName
    if ($LASTEXITCODE -ne 0) { throw "Stopped at $($_.Name). Nothing in that script was applied." }
  }

# 3. Confirm the version now matches the one in the run summary, then run the schema check (step 3 below)
psql -X -c "SELECT version_num FROM alembic_version;"
psql -X -f .\verify-schema.sql
Remove-Item Env:PGPASSWORD
```

The access token lasts about an hour. If a later command fails to sign in, run the `$env:PGPASSWORD` line again.

You can also open each script in the VS Code PostgreSQL extension or pgAdmin, connected the same way, and run the whole file. Run them one at a time, in number order.

3. **Double-check the result** with [`verify-schema.sql`](verify-schema.sql). It only reads, so it's safe to run at any time, including after a release with no new scripts:

The PowerShell block above already runs it. On its own, set the `$env:` lines again, then:

```powershell
psql -X -f .\verify-schema.sql
```

Or open it in the VS Code PostgreSQL extension or pgAdmin and run it against `psqldb-hr-calib-prod-ae-01`. It returns one row per check, and **every row's `result` should be `OK`**:

| Check | What it confirms |
| --- | --- |
| `table …` (one row per table) | The table exists with the expected number of columns, and there are no unexpected tables |
| `total tables` | The number of tables matches this release |
| `database version` | The database is at this release's version (the run summary shows the same number) |
| `app_data_state seed row` | The app's starting row is in place |
| `app can read/write all tables` | `id-app-hr-calib-prod-ae-01` can read and write every data table |
| `app can read version, not change it` | The app can read the version marker but not change it |
| `app cannot create tables` | The app can't change the schema |

Rows that need attention sort to the top and say `CHECK`. If any row says `CHECK`, don't approve: send the results to the development team.

4. In the GitHub run, approve **production-database**. Then the **production** approvers can deploy the app.

## First administrator (once per environment)

Signing in with Microsoft proves who someone is. It doesn't give access: the app only lets in people listed in its own `app_users` table, as `manager`, `hr_partner` or `administrator`. Entra roles and HR extract columns never grant access. A new database has no users, so **every sign-in is refused (403) until the first administrator exists**. That administrator then invites everyone else, and grants teams, in the app.

[`first-administrator.sql`](first-administrator.sql) creates that first administrator. It does the same as `python -m app.bootstrap_admin`, for when the app server can't be reached.

1. Get the person's **Object ID**: Entra admin centre → Users → the person → **Object ID**. It's not their email address, and not the app's client ID.
2. Open `first-administrator.sql` and replace `PASTE-ENTRA-OBJECT-ID-HERE` with that Object ID. Check that `tenant_id` matches app-web's `ENTRA_TENANT_ID` (CPA Australia's tenant is filled in).
3. Run it the same way as the upgrade scripts, after them:

```powershell
psql -X -v ON_ERROR_STOP=1 -f .\first-administrator.sql
```

The last query should show one row: `administrator`, `t` (active) and the Object ID.

The script refuses to run if the upgrade scripts haven't been applied, if the Object ID wasn't filled in or isn't a valid ID, or if **any** user already exists. After the first administrator is created, add and remove users only in the app, where each change is audited. Don't commit a copy of the script with a real Object ID filled in.

## Adding an administrator when the app can't be used

[`add-user.sql`](add-user.sql) adds an administrator directly, for when users already exist but nobody can add one in the app (for example, the only administrator has left). Its comments explain the tenant ID and the Object ID, and how to find them. Replace `PASTE-ENTRA-OBJECT-ID-HERE` in both places and run it the same way:

```powershell
psql -X -v ON_ERROR_STOP=1 -f .\add-user.sql
```

If the person already has a row, the script changes nothing and returns no row. The final query shows their existing row. The change isn't recorded in the app's audit trail, so note who ran it and why. As with the first administrator, don't commit a copy with a real Object ID filled in.

## For developers

Every Alembic migration in `backend/migrations/versions/` has a generated script here. After adding or changing a migration:

```bash
python scripts/generate-database-scripts.py
```

Commit the new script, and the regenerated `verify-schema.sql`, with the migration. CI fails if they don't match (`--check`), and `scripts/verify-database-scripts.sh` runs all the scripts and `verify-schema.sql` on a real PostgreSQL in CI and compares the result with the online migrations. Write new migrations so they work as plain SQL: no reading rows into Python. If a migration has to transform existing data in Python, discuss with the database administrators how it will be applied.
