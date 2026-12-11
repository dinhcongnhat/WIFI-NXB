-- Run ONLY when rolling the app back to an image older than the feature-RBAC release.
-- Old images accept roles ADMIN | OPERATOR | VIEWER only; without this every account gets 401.
BEGIN;
ALTER TABLE "admins" DROP CONSTRAINT IF EXISTS "admins_role_check";
UPDATE "admins" SET "role" = 'ADMIN' WHERE "role" = 'SUPERADMIN';
-- Old roles are global. Never widen a scoped account: only an operator that already edits every
-- network feature keeps OPERATOR; every other scoped account becomes VIEWER and is disabled until a
-- Superadmin reviews it (old VIEWER can read every feature, more than its scope allowed).
UPDATE "admins" SET "role" = 'VIEWER', "disabled" = true WHERE "role" IN ('OPERATOR', 'EDITOR')
 AND NOT ("role" = 'OPERATOR' AND "permissions"->>'monitor' = 'edit' AND "permissions"->>'unifi' = 'edit' AND "permissions"->>'mikrotik' = 'edit');
ALTER TABLE "admins" ALTER COLUMN "role" SET DEFAULT 'VIEWER';
ALTER TABLE "admins" ADD CONSTRAINT "admins_role_check" CHECK ("role" IN ('ADMIN','OPERATOR','VIEWER'));
-- The permissions column is left in place (old code ignores it); drop it only if re-baselining:
-- ALTER TABLE "admins" DROP COLUMN "permissions";
-- DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261209120000_admin_feature_rbac';
COMMIT;
