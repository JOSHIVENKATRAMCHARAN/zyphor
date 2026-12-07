-- Store encrypted file payloads in Prisma Postgres in request-sized chunks.
CREATE TABLE "file_chunks" (
  "file_id" TEXT NOT NULL,
  "chunk_index" INTEGER NOT NULL,
  "data" BYTEA NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "file_chunks_pkey" PRIMARY KEY ("file_id", "chunk_index"),
  CONSTRAINT "file_chunks_file_id_fkey"
    FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

ALTER TABLE "files"
  ALTER COLUMN "storage_provider" SET DEFAULT 'prisma-postgres',
  ALTER COLUMN "storage_status" SET DEFAULT 'PENDING';

-- Legacy PostgreSQL BYTEA rows remain available under the new provider name.
UPDATE "files"
SET "storage_provider" = 'prisma-postgres', "storage_status" = 'AVAILABLE'
WHERE "data" IS NOT NULL;

-- Blob-only records cannot be served after removing the Blob integration.
-- Keep their metadata, but hide them from new download reservations.
UPDATE "files"
SET "storage_status" = 'UNAVAILABLE'
WHERE "storage_provider" = 'vercel-blob' AND "data" IS NULL;

DROP TABLE IF EXISTS "storage_cleanup_state";
