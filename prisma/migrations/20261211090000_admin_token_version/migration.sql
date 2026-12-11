-- Revokes admin JWTs on password reset or disable (security audit F-4084fad9e6 / F-65aec57403).
ALTER TABLE "admins" ADD COLUMN IF NOT EXISTS "token_version" INTEGER NOT NULL DEFAULT 1;
