-- CalibrationApp: create the FIRST application administrator. Run once per environment.
--
-- Same effect as `python -m app.bootstrap_admin --object-id ...`, for environments where the app
-- server can't be reached. Access comes only from the app's own users table, never from Entra
-- roles or HR extracts, so until one administrator exists every sign-in is refused (403).
-- The script refuses to run if any user already exists. Add everyone else in the app.
--
-- Before running, replace the two values below:
--   admin_object_id: Entra admin centre > Users > the person > Object ID
--                    (not their email address and not the app's client ID)
--   tenant_id:       the app's ENTRA_TENANT_ID setting (CPA Australia's tenant shown)
-- Run in the application database as the Entra administrator group. See database/README.md.

BEGIN;

DO $$
DECLARE
    admin_object_id text := 'PASTE-ENTRA-OBJECT-ID-HERE';
    tenant_id       text := '8d38bb39-597f-45b8-8be9-24005692c305';
BEGIN
    IF to_regclass('app_users') IS NULL THEN
        RAISE EXCEPTION 'app_users does not exist. Run the upgrade scripts first.';
    END IF;
    IF EXISTS (SELECT 1 FROM app_users) THEN
        RAISE EXCEPTION 'Users already exist. Add further users from the app, not with this script.';
    END IF;
    IF admin_object_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR tenant_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Replace admin_object_id (and check tenant_id) with the Entra IDs before running.';
    END IF;
    -- Lower-case canonical IDs, exactly as the app compares them with the sign-in token.
    INSERT INTO app_users (id, tenant_id, object_id, role, active)
    VALUES (gen_random_uuid()::text, tenant_id::uuid::text, admin_object_id::uuid::text, 'administrator', true);
    RAISE NOTICE 'Initial administrator registered. Sign in with the matching Microsoft account.';
END $$;

COMMIT;

-- Check: exactly one row, role administrator, active true.
SELECT role, active, object_id FROM app_users;
