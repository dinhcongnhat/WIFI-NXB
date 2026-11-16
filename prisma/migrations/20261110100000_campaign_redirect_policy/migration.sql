-- Existing campaigns retain their single redirect URL until a policy is saved.
ALTER TABLE "campaigns" ADD COLUMN "redirect_policy" JSONB;
