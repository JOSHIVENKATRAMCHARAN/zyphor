import { prisma } from "@/lib/db";
import { getExpectedUploadChunkBytes, getUploadChunkCount } from "./chunking";
import { StorageError } from "./types";

/** Stream legacy BYTEA files and current chunked files from PostgreSQL. */
export async function getPostgresFileStream(fileId: string, size: number): Promise<ReadableStream<Uint8Array>> {
  const file = await prisma.file.findUnique({
    where: { id: fileId },
    select: { data: true },
  });
  if (!file) throw new StorageError("File data is unavailable.", 404);

  const legacyBytes = file.data;
  if (legacyBytes !== null) {
    if (legacyBytes.byteLength !== size) throw new StorageError("Stored file size does not match its metadata.");
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(legacyBytes);
        controller.close();
      },
    });
  }

  if (!Number.isSafeInteger(size) || size <= 0) throw new StorageError("Stored file size is invalid.");
  const chunkCount = getUploadChunkCount(size);
  const parts = await prisma.$queryRaw<Array<{ chunk_index: number; byte_length: number }>>`
    SELECT "chunk_index", octet_length("data") AS "byte_length"
    FROM "file_chunks"
    WHERE "file_id" = ${fileId}
    ORDER BY "chunk_index" ASC
  `;
  if (
    parts.length !== chunkCount ||
    parts.some((part, index) =>
      part.chunk_index !== index || part.byte_length !== getExpectedUploadChunkBytes(size, index),
    )
  ) {
    throw new StorageError("Stored file data is incomplete.");
  }

  let nextChunk = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (nextChunk >= chunkCount) {
        controller.close();
        return;
      }

      try {
        const chunk = await prisma.fileChunk.findUnique({
          where: { file_id_chunk_index: { file_id: fileId, chunk_index: nextChunk } },
          select: { data: true },
        });
        if (!chunk) throw new StorageError("Stored file chunk is unavailable.");
        controller.enqueue(new Uint8Array(chunk.data));
        nextChunk += 1;
      } catch (error) {
        controller.error(error);
      }
    },
  });
}
