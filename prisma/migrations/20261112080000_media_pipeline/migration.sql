CREATE TABLE "media_upload_sessions" (
    "id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "folder_id" TEXT,
    "incoming_key" TEXT NOT NULL,
    "multipart_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'uploading',
    "checksum" TEXT,
    "error" TEXT,
    "output_key" TEXT,
    "thumbnail_key" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_upload_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "media_upload_parts" (
    "session_id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "size" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "etag" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_upload_parts_pkey" PRIMARY KEY ("session_id","number")
);

CREATE TABLE "media_processing_jobs" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lease_owner" TEXT,
    "lease_until" TIMESTAMP(3),
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_processing_jobs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "media_upload_sessions_incoming_key_key" ON "media_upload_sessions"("incoming_key");

CREATE UNIQUE INDEX "media_upload_sessions_output_key_key" ON "media_upload_sessions"("output_key");

CREATE INDEX "media_upload_sessions_owner_id_status_idx" ON "media_upload_sessions"("owner_id", "status");

CREATE INDEX "media_upload_sessions_expires_at_idx" ON "media_upload_sessions"("expires_at");

CREATE UNIQUE INDEX "media_processing_jobs_session_id_key" ON "media_processing_jobs"("session_id");

CREATE INDEX "media_processing_jobs_status_lease_until_idx" ON "media_processing_jobs"("status", "lease_until");

ALTER TABLE "media_upload_parts" ADD CONSTRAINT "media_upload_parts_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "media_upload_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "media_processing_jobs" ADD CONSTRAINT "media_processing_jobs_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "media_upload_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

