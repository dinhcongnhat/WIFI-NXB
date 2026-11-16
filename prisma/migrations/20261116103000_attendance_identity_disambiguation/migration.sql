-- Preserve existing registrations while separating the internal uniqueness key
-- from the user-entered display/identifier value.
ALTER TABLE "attendance_registrations"
  ADD COLUMN IF NOT EXISTS "identity_key" TEXT;

UPDATE "attendance_registrations"
SET "identity_key" = 'legacy:' || "id"
WHERE "identity_key" IS NULL;

ALTER TABLE "attendance_registrations"
  ALTER COLUMN "identity_key" SET NOT NULL;

DROP INDEX IF EXISTS "attendance_registrations_session_id_identity_value_key";

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_registrations_session_id_identity_key_key"
  ON "attendance_registrations"("session_id", "identity_key");
