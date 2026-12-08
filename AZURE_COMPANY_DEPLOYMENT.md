# Company deployment

The company application runs on Linux Azure App Service with Python 3.12 and PostgreSQL. Node 24 LTS builds the React frontend; Node is not required to serve the built application. The frontend and API are packaged together and served by FastAPI from one HTTPS origin. See [Architecture and access](docs/IT_REVIEW_START_HERE.md).

## Application settings

| Setting | Value |
| --- | --- |
| `DEPLOYMENT_PROFILE` | `company_azure` |
| `DATABASE_URL` | PostgreSQL SQLAlchemy URL with `sslmode=verify-full` and a trusted CA bundle. With Entra sign-in the user is the database role and there is **no password** |
| `DATABASE_AUTH` | `entra_managed_identity` (production: PostgreSQL is Entra-only) or `password` |
| `DATABASE_ENTRA_CLIENT_ID` | Client ID of the app's user-assigned managed identity (`id-app-hr-calib-prod-ae-01`) |
| `ENTRA_TENANT_ID` | Entra tenant UUID |
| `ENTRA_AUDIENCE` | API client UUID expected in the v2 token audience |
| `ENTRA_SPA_CLIENT_ID` | SPA client UUID |
| `ENTRA_API_SCOPE` | Full delegated scope, normally `api://<API-client-ID>/access_as_user` |
| `IDLE_TIMEOUT_MINUTES` | Optional. Minutes of no input before the browser signs the user out (2-480, default 30); a warning shows 60 seconds before |
| `CORS_ORIGINS` | Application HTTPS origin, without a trailing slash (production: `https://hr-calibration.cpaaustralia.com.au`) |
| `PROTOTYPE_MODE` | `false` |
| `SEED_DEMO_DATA` | `false` |
| `DEFAULT_MANAGER_ACCESS` | `false` until HR and security sign off. When `true`, an active Workforce employee whose Entra identity an administrator has imported (Configure → Access → Import identity mappings) gets a manager account on first sign-in, scoped to their reporting descendants and never their own record. Explicit accounts, roles, proxies and deactivations are unchanged; a deactivated account is never reactivated. Removing a deactivated account record (Configure → Access → Remove) is different: with this switch on, a person who is still mapped and current gets a new default manager account at their next sign-in, and the Access page warns before removal. Keep the record deactivated to keep them out. Entra enterprise-application assignment still controls who can sign in at all. Turning it back to `false` removes access from automatically created accounts on their next request. |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `false` when the package ships `python_packages/` (the deployment pipeline does); `true` only for a source ZIP built without it |

## Microsoft Entra registration (SPA)

Sign-in uses the authorization code flow with PKCE (via `@azure/msal-browser`) and a full-page redirect, as in the CPA Entra ID SSO & PKCE Developer Integration Guide. Register these on the **SPA app registration**, under Authentication, platform type **Single-page application** (not Web, not Mobile/desktop). URIs must match exactly, including scheme, host and no trailing slash.

| Environment | Sign-in redirect URI | Post-logout redirect URI (also register it as an SPA redirect URI) |
| --- | --- | --- |
| Production | `https://<app-host>/login/callback` | `https://<app-host>/logout` |
| Local testing | `http://localhost:5180/login/callback` | `http://localhost:5180/logout` |

- Entra only honours a post-logout redirect that is also registered as a redirect URI, so add both URIs in the SPA platform list. No front-channel logout URL is needed.
- Local testing uses the Vite dev server on port 5180, which proxies `/api` to the API on port 8010 and serves `index.html` for `/login/callback` and `/logout` by default (single-page-app fallback). Use `localhost`, not `127.0.0.1`, because Entra treats them as different URIs.
- Do not enable implicit grant or hybrid flow tokens.
- Turn on **Assignment required** on the API enterprise application (and the SPA one if used) so only assigned users and groups can obtain tokens. Users who sign in but are not yet granted access in the app see an "access" message after sign-in.
- The browser keeps tokens in `sessionStorage` (per tab, cleared when the tab closes) so a refresh does not force a new sign-in. Nothing is stored in `localStorage` or cookies.
- The server serves `index.html` for exactly `/`, `/login/callback` and `/logout`.

Credentials come from environment/secret configuration, not the repository. `.env.example` documents placeholder values.

Example URL shapes:

```text
# Entra sign-in (production): the role name is the managed identity's name; no password
postgresql+psycopg2://id-app-hr-calib-prod-ae-01@HOST.postgres.database.azure.com:5432/APP_DATABASE?sslmode=verify-full&sslrootcert=/etc/ssl/certs/ca-certificates.crt&connect_timeout=10
# Password sign-in (other environments)
postgresql+psycopg2://APP_USER:ENCODED_PASSWORD@HOST.postgres.database.azure.com:5432/APP_DATABASE?sslmode=verify-full&sslrootcert=/etc/ssl/certs/ca-certificates.crt&connect_timeout=10
```

Use the CA bundle path available in the hosting image. With `DATABASE_AUTH=entra_managed_identity`, each new connection gets a short-lived Entra access token for the managed identity and uses it as the password, so there's no database secret to store. The URL contains no secret, so it doesn't need to be a Key Vault reference.

## Build and package

With backend dependencies installed and from the repository root:

```bash
cd frontend
npm ci
npm run build
cd ..
python scripts/package-company-azure.py --output /tmp/calibration-company.zip
```

The ZIP allowlists runtime code, migrations, dependency files, built assets and startup scripts. It excludes extracts, uploaded workbooks, local databases, credentials, test output and personal deployment helpers. Without further options it is a source package, and App Service installs Python requirements during deployment.

To ship pre-built dependencies instead (what the pipeline does), install them for Linux and Python 3.12 and pass the directory:

```bash
python -m pip install --only-binary=:all: --platform manylinux2014_x86_64 --python-version 3.12 \
  --implementation cp --target /tmp/python_packages -r backend/requirements.txt
python scripts/package-company-azure.py --output /tmp/calibration-company.zip --python-packages /tmp/python_packages
```

They are stored under `python_packages/`, and `startup.sh` puts that directory first on `PYTHONPATH`. The app then needs no PyPI access, and it runs exactly the dependency versions that were tested.

Startup command:

```text
bash /home/site/wwwroot/startup-company-azure.sh
```

This forces the company profile, validates settings, **checks that the database schema matches this release** (`app.schema_check`) and starts Uvicorn. Company startup doesn't migrate: the app identity can only read and write data. In production a database administrator applies the schema upgrade by hand with the SQL scripts in [database/](database/README.md) while the deployment pipeline pauses. Startup stops if the schema isn't current. Other profiles still run `alembic upgrade head` at startup; PostgreSQL migrations use an advisory lock.

## Initial administrator

For an empty application user table, run in the application environment:

```bash
cd /home/site/wwwroot
PYTHONPATH=python_packages:backend python -m app.bootstrap_admin --object-id VERIFIED_ENTRA_USER_OBJECT_ID
```

In production the app server is only reachable from the private network, so a database administrator uses the SQL equivalent instead: [database/first-administrator.sql](database/README.md#first-administrator-once-per-environment).

The matching Entra account becomes the initial application administrator. Subsequent accounts/grants use administrator-authorised API functions. A valid Microsoft sign-in alone does not grant employee access.

## Health and tests

- `/healthz`: process liveness.
- Authenticated `/api/health`: PostgreSQL query and visible employee count.
- `scripts/verify-company-azure.py --url https://APP_HOST`: optional read-only connection/configuration check; its authenticated portion reads a token from `CALIBRATION_ACCESS_TOKEN`.
- [Acceptance pack](tests/acceptance/README.md): API/component commands, disposable Playwright server and manual scenarios. Automated tests create/modify test data and use disposable databases.

`ci.yml` validates builds and tests and packages the application. `deploy-production.yml` deploys it (see below). Local `run_prototype.py` and `run_e2e.py` runners use fictional data and simulated accounts, separate from company mode.

## Deployment pipeline (production)

`.github/workflows/deploy-production.yml` deploys to the landing zone `rg-hr-calib-prod-ae-01`. It only runs when started by hand (**Actions → Deploy production → Run workflow**, on `main`); pushing to `main` runs the checks in `ci.yml` but doesn't deploy. Every job, in this workflow and in `ci.yml`, runs on CPA's private runners (`cpaaustralia-private-runner-group` / `cpaaustralia-private-linux-x64`, Ubuntu 24.04 with VNet injection).

1. **validate**: runs all of `ci.yml` (backend, frontend, acceptance, browser tests, Gitleaks).
2. **build**: builds the frontend, installs the pinned Python wheels for Linux and Python 3.12, checks that they import on their own (including `PyJWT[crypto]` support for RS256 tokens), then packages the ZIP with a SHA-256 checksum. It also publishes the **database-upgrade-scripts** artifact and states in the run summary which database version the release needs.
3. **database** (pause): waits for approval on the `production-database` environment. CPA's runners may not connect to the database, so a database administrator applies any new upgrade scripts by hand, following [database/README.md](database/README.md), and then this is approved. Most releases have no new script, and the check takes a minute.
4. **deploy**:
   - waits for approval on the `production` environment and verifies the checksum;
   - signs in with OIDC as the deploy managed identity;
   - runs a read-only preflight of the App Service configuration;
   - deploys the ZIP with `az webapp deploy --clean true`;
   - if the variable `DEPLOY_SMOKE_TEST` is `true`, smoke-tests `/healthz`, the frontend and unauthenticated API denial. If the database wasn't upgraded, the app's startup check stops it and the smoke test fails. The smoke test is **off by default**: `hr-calibration.cpaaustralia.com.au` uses a certificate from CPA's internal CA (`CPA-CA`), which the runners don't trust, so curl fails (error 60) even when the app is healthy. While it's off, the run summary lists the same three checks to do by hand. Turn it on (set `DEPLOY_SMOKE_TEST` to `true` on the `production` environment or the repository) once the runner trusts `CPA-CA`. Never work around it with `curl -k`.

The pipeline never connects to PostgreSQL. The application serves the SPA and `/api` from one origin, so only `app-web-hr-calib-prod-ae-01` is deployed and the custom domain stays on it. `app-api-hr-calib-prod-ae-01` is not used by this application. There is no deployment slot, so each deployment restarts the app briefly. The schema is upgraded while the previous release is still serving, so upgrades must stay backward compatible (additive) for one release.

### One-off prerequisites

These are infrastructure and configuration items, managed in Terraform where possible, rather than changes made by the pipeline.

| Owner | Item |
| --- | --- |
| Infra | Federated credential on `id-deploy-hr-calib-prod-ae-01`: issuer `https://token.actions.githubusercontent.com`, subject `repo:cpaaustralia@309993631/cpa-hr-calib-apps@1435276790:environment:production` (CPA's GitHub Enterprise includes the organisation and repository IDs in the subject; copy it from the `azure/login` log if they ever change), audience `api://AzureADTokenExchange` |
| Infra | Confirm the `deploy_web` role assignment grants deployment and app-setting read on `app-web` (for example Website Contributor) |
| Infra | Confirm the private runner group can reach `pep-web` and resolve `app-web-hr-calib-prod-ae-01.scm.azurewebsites.net` through privatelink DNS |
| Infra | `app-web`: change the runtime from Node to `PYTHON\|3.12`; HTTPS Only; startup command `bash /home/site/wwwroot/startup-company-azure.sh`; VNet integration on `snet-web`; the application settings above; `SCM_DO_BUILD_DURING_DEPLOYMENT=false` |
| Infra / firewall | Outbound `snet-web-hr-calib-prod-ae-01` → `login.microsoftonline.com:443` (Entra token-signing keys). The as-built only allows this from `snet-api` |
| Infra / firewall | None for the database: the runners don't connect to PostgreSQL (security decision), and `app-web` reaches it through its VNet integration |
| Infra | Retire `app-api-hr-calib-prod-ae-01`, or leave it stopped; it isn't used |
| Infra / DNS | Already built: `hr-calibration.cpaaustralia.com.au` on `app-web` with its certificate. Internal DNS must resolve it for the smoke test |
| DBA | Create the Entra roles and grants below, then apply the [upgrade scripts](database/README.md) when a deployment pauses for them |
| Entra | Already built: SPA redirect `/login/callback`, logout URL `/logout`, and the API's `access_as_user` scope. **To do:** also add `/logout` to the SPA redirect URIs, because Entra only returns users there after sign-out if it is a registered redirect URI (see "Microsoft Entra registration (SPA)" above) |
| GitHub admin | Environment `production-database`: required reviewers (whoever confirms the database upgrade) and deployment branch rule `main`. It must exist with reviewers before the first run, or the run won't pause |
| GitHub admin | Environment `production`: required reviewers, deployment branch rule `main`, and variables `AZURE_CLIENT_ID` (deploy identity client ID), `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID` |
| GitHub admin | Allow this repository to use `cpaaustralia-private-runner-group` |
| Network | Private runners need outbound access to github.com (actions and artifacts), npm, PyPI, the Gitleaks release download, Azure sign-in and ARM, and app-web's SCM endpoint. If the firewall inspects TLS, the runner image must trust the inspection CA. Browser tests use the runner's preinstalled Chrome, so `cdn.playwright.dev` and the Ubuntu apt mirrors aren't needed |

PostgreSQL roles: run as a member of the Entra administrator group (`sqlaccess-psql-hr-calib-prod-ae-01`). The administrator group owns the schema and applies the upgrade scripts; the app identity only reads and writes data. Each upgrade script grants the app identity access to the tables it creates.

```sql
-- In the "postgres" database
SELECT * FROM pgaadauth_create_principal('id-app-hr-calib-prod-ae-01', false, false);

-- In the application database
GRANT CONNECT ON DATABASE "psqldb-hr-calib-prod-ae-01" TO "id-app-hr-calib-prod-ae-01";
GRANT USAGE ON SCHEMA public TO "id-app-hr-calib-prod-ae-01";
```

The database role for `id-deploy-hr-calib-prod-ae-01` (created when the pipeline was going to migrate) is no longer used. It can be dropped, or kept with no rights; `id-deploy` itself is still needed for the Azure deployment.

Optional environment variables: `DEPLOY_SMOKE_TEST` (`true` turns on the automated smoke test after deployment; off by default, see above), `APP_URL` (smoke-test origin; default `https://hr-calibration.cpaaustralia.com.au`, and it must equal app-web's `CORS_ORIGINS`), `AZURE_RESOURCE_GROUP` and `AZURE_WEBAPP_NAME`.

The preflight never changes Azure. It prints setting names, plus the values of the non-secret `CORS_ORIGINS` and `DATABASE_AUTH` when they're wrong. It fails if the runtime, startup command, HTTPS Only, required settings, `SCM_DO_BUILD_DURING_DEPLOYMENT`, `CORS_ORIGINS` or `DATABASE_AUTH` don't match, so configuration drift is fixed in Terraform rather than overwritten by the pipeline. After the first deployment, create the initial administrator as described above.
