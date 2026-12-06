-- Additive migration. Existing PostgreSQL file bytes are retained until the
-- separately documented, verified Blob migration has been run.
ALTER TABLE "links"
  ADD COLUMN "burn_after_download" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "lifecycle_status" TEXT NOT NULL DEFAULT 'ACTIVE';

ALTER TABLE "files"
  ADD COLUMN "storage_url" TEXT,
  ADD COLUMN "storage_provider" TEXT NOT NULL DEFAULT 'postgres-legacy',
  ADD COLUMN "storage_status" TEXT NOT NULL DEFAULT 'LEGACY';

CREATE TABLE "download_reservations" (
  "id" TEXT NOT NULL,
  "link_id" TEXT NOT NULL,
  "file_id" TEXT NOT NULL,
  "user_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "completed_at" TIMESTAMP(3),
  CONSTRAINT "download_reservations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "download_reservations_link_id_expires_at_idx"
  ON "download_reservations"("link_id", "expires_at");

ALTER TABLE "download_reservations"
  ADD CONSTRAINT "download_reservations_link_id_fkey"
    FOREIGN KEY ("link_id") REFERENCES "links"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "download_reservations_file_id_fkey"
    FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "download_reservations_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "storage_cleanup_state" (
  "id" TEXT NOT NULL,
  "cursor" TEXT,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "storage_cleanup_state_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "rate_limits_identifier_action_expires_at_idx"
  ON "rate_limits"("identifier", "action", "expires_at");

ALTER TABLE "download_logs" DROP CONSTRAINT "download_logs_user_id_fkey";
ALTER TABLE "download_logs" ALTER COLUMN "user_id" DROP NOT NULL;
ALTER TABLE "download_logs"
  ADD CONSTRAINT "download_logs_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
