-- CalibrationApp: add an administrator directly in the database.
--
-- Use this only when an administrator can't be added in the app (for example, the only
-- administrator has left). Normally add users in the app, where each change is audited.
-- For a brand-new environment with no users, use first-administrator.sql instead.
--
-- How sign-in maps to this table:
--   When someone signs in, their Microsoft Entra access token carries two IDs: the tenant
--   ID (claim "tid") and the user's object ID (claim "oid"). The app looks up the app_users
--   row matching that pair, and that row alone decides their role. Email, name, Entra roles
--   and HR import columns never grant access.
--
-- Before running, set the two values in the INSERT below:
--
--   tenant_id  Identifies CPA Australia's Entra directory (the organisation), not a person.
--              It's the same for every user, and must match the app's ENTRA_TENANT_ID
--              setting. CPA Australia's tenant is filled in.
--
--   object_id  Identifies one specific person in that directory: the account being made an
--              administrator. It is NOT their email address and NOT the app's client ID.
--              Find it in any of these places:
--                - Entra admin centre (entra.microsoft.com) > Users > the person > Object ID
--                - Azure CLI:  az ad user show --id person@cpaaustralia.com.au --query id -o tsv
--                - Your own:   az ad signed-in-user show --query id -o tsv
--                - The "oid" claim in one of their app access tokens (paste it into jwt.ms)
--              To check whose account an ID is:
--                az ad user show --id <object-id> --query userPrincipalName -o tsv
--
-- Don't commit a copy of this script with a real object ID filled in.
-- Run in the application database as the Entra administrator group. See database/README.md:
--   psql -X -v ON_ERROR_STOP=1 -f .\add-user.sql

BEGIN;

INSERT INTO app_users (id, tenant_id, object_id, role, active)
VALUES (
  gen_random_uuid()::text,
  -- tenant_id: CPA Australia's Entra tenant (must match ENTRA_TENANT_ID).
  lower('8d38bb39-597f-45b8-8be9-24005692c305'::uuid::text),
  -- object_id: the person's Entra Object ID. Lower-cased so it matches the token exactly.
  -- The ::uuid cast makes the script fail if the placeholder hasn't been replaced.
  lower('PASTE-ENTRA-OBJECT-ID-HERE'::uuid::text),
  'administrator',
  TRUE
)
-- If this person already has a row, nothing is inserted and no row is returned.
-- That includes a row that is inactive or has another role: it is NOT changed.
-- Use the check query below to see the existing row.
ON CONFLICT (tenant_id, object_id) DO NOTHING
RETURNING id, object_id, role, active;

COMMIT;

-- Check: the person should have one row, role administrator, active true.
-- Replace the placeholder here too.
SELECT id, object_id, role, active
FROM app_users
WHERE tenant_id = '8d38bb39-597f-45b8-8be9-24005692c305'
  AND object_id = lower('PASTE-ENTRA-OBJECT-ID-HERE');
