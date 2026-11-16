-- Additive durable Portal consent queue.
CREATE TABLE "portal_grant_attempts" (
    "id" TEXT NOT NULL,
    "scope_key" TEXT NOT NULL,
    "context_key" TEXT NOT NULL,
    "connection_id" TEXT NOT NULL,
    "site" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "wlan_id" TEXT NOT NULL,
    "mac" TEXT NOT NULL,
    "ap_mac" TEXT NOT NULL,
    "epoch" TEXT NOT NULL,
    "source_ip" TEXT,
    "encrypted_context" TEXT NOT NULL,
    "accepted_at" TIMESTAMP(3) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'accepted',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "retries" INTEGER NOT NULL DEFAULT 0,
    "retry_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_until" TIMESTAMP(3),
    "redirect_url" TEXT,
    "error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portal_grant_attempts_pkey" PRIMARY KEY ("id")
);


CREATE UNIQUE INDEX "portal_grant_attempts_scope_key_key" ON "portal_grant_attempts"("scope_key");
CREATE INDEX "portal_grant_attempts_state_retry_at_idx" ON "portal_grant_attempts"("state", "retry_at");
CREATE INDEX "portal_grant_attempts_expires_at_idx" ON "portal_grant_attempts"("expires_at");
