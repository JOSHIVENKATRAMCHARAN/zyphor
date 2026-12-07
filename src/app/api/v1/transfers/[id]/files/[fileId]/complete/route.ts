import { NextRequest } from "next/server";
import { authenticateApiKey, enforceApiRateLimit } from "@/lib/api-key-auth";
import { prisma } from "@/lib/db";
import { isValidLinkId, isValidUuid, noStoreJson } from "@/lib/security";
import { getExpectedUploadChunkBytes, getUploadChunkCount } from "@/lib/storage/chunking";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; fileId: string }> };
type ChunkSummary = { chunk_index: number; byte_length: number };

function hasCompleteChunks(chunks: ChunkSummary[], size: number): boolean {
  const count = getUploadChunkCount(size);
  return chunks.length === count && chunks.every((chunk, index) =>
    chunk.chunk_index === index && chunk.byte_length === getExpectedUploadChunkBytes(size, index),
  );
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const auth = await authenticateApiKey(request, "transfers:write");
    if (!auth.context) return auth.response;
    const limited = await enforceApiRateLimit(request, auth.context, "file_complete", 120, 15);
    if (limited) return limited;

    const { id, fileId } = await context.params;
    if (!isValidLinkId(id) || !isValidUuid(fileId)) return noStoreJson({ error: "Invalid transfer or file id." }, { status: 400 });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM files WHERE id = ${fileId} FOR UPDATE`;
      const file = await tx.file.findUnique({
        where: { id: fileId },
        select: {
          id: true,
          link_id: true,
          size: true,
          storage_provider: true,
          storage_status: true,
          link: { select: { user_id: true, expires_at: true, lifecycle_status: true } },
        },
      });
      if (!file || file.link_id !== id || file.link.user_id !== auth.context!.userId) throw new Error("FILE_NOT_FOUND");
      if (file.storage_provider !== "prisma-postgres") throw new Error("FILE_NOT_AVAILABLE");
      if (file.storage_status === "AVAILABLE") return;
      if (file.storage_status !== "PENDING" || file.link.expires_at <= new Date() || file.link.lifecycle_status !== "PENDING") {
        throw new Error("FILE_NOT_AVAILABLE");
      }

      const chunks = await tx.$queryRaw<ChunkSummary[]>`
        SELECT "chunk_index", octet_length("data") AS "byte_length"
        FROM "file_chunks"
        WHERE "file_id" = ${fileId}
        ORDER BY "chunk_index" ASC
      `;
      if (!hasCompleteChunks(chunks, file.size)) throw new Error("FILE_INCOMPLETE");
      await tx.file.update({ where: { id: fileId }, data: { storage_status: "AVAILABLE" } });
    }, { maxWait: 5_000, timeout: 10_000 });

    return noStoreJson({ success: true, fileId, status: "AVAILABLE" });
  } catch (error) {
    if (error instanceof Error && error.message === "FILE_NOT_FOUND") return noStoreJson({ error: "File not found." }, { status: 404 });
    if (error instanceof Error && error.message === "FILE_NOT_AVAILABLE") return noStoreJson({ error: "This file is no longer accepting uploads." }, { status: 409 });
    if (error instanceof Error && error.message === "FILE_INCOMPLETE") return noStoreJson({ error: "Some encrypted chunks are missing or have the wrong size." }, { status: 409 });
    console.error("API file completion failed:", error);
    return noStoreJson({ error: "Unable to complete this file upload." }, { status: 503 });
  }
}
