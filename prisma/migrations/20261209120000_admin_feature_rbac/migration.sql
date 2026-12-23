-- Feature-based RBAC: SUPERADMIN | OPERATOR (Giám sát/vận hành) | EDITOR (Biên tập).
ALTER TABLE "admins" ADD COLUMN "permissions" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "admins" ALTER COLUMN "role" SET DEFAULT 'OPERATOR';
-- The role check from 20261021140000_network_monitoring only knows ADMIN/OPERATOR/VIEWER.
ALTER TABLE "admins" DROP CONSTRAINT IF EXISTS "admins_role_check";

-- The built-in "admin" account is the Superadmin.
UPDATE "admins" SET "role" = 'SUPERADMIN' WHERE "username" = 'admin' AND "role" = 'ADMIN';
-- Never leave the system without a Superadmin: if "admin" does not exist, keep every former ADMIN.
UPDATE "admins" SET "role" = 'SUPERADMIN'
 WHERE "role" = 'ADMIN' AND NOT EXISTS (SELECT 1 FROM "admins" WHERE "role" = 'SUPERADMIN');
-- Other administrators and operators keep every feature, without account/system management.
UPDATE "admins" SET "role" = 'OPERATOR',
 "permissions" = '{"dashboard":"edit","monitor":"edit","attendance":"edit","templates":"edit","campaigns":"edit","media":"edit","reports":"edit","unifi":"edit","mikrotik":"edit"}'
 WHERE "role" IN ('ADMIN', 'OPERATOR');
-- Former read-only viewers keep only the monitoring tab, read-only.
UPDATE "admins" SET "role" = 'OPERATOR', "permissions" = '{"monitor":"view"}' WHERE "role" = 'VIEWER';
-- Anything else is unknown; disable it with no access rather than guess.
UPDATE "admins" SET "role" = 'OPERATOR', "permissions" = '{}', "disabled" = true
 WHERE "role" NOT IN ('SUPERADMIN', 'OPERATOR', 'EDITOR');
ALTER TABLE "admins" ADD CONSTRAINT "admins_role_check" CHECK ("role" IN ('SUPERADMIN','OPERATOR','EDITOR'));
