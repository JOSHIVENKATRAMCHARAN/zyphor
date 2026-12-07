ALTER TABLE "files"
  ADD COLUMN "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "files_storage_provider_storage_status_created_at_idx"
  ON "files"("storage_provider", "storage_status", "created_at");
