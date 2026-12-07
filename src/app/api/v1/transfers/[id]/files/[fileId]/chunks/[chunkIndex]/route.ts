import { NextRequest } from "next/server";
import { authenticateApiKey, enforceApiRateLimit } from "@/lib/api-key-auth";
import { prisma } from "@/lib/db";
import { isValidLinkId, isValidUuid, noStoreJson } from "@/lib/security";
import { getExpectedUploadChunkBytes, getUploadChunkCount, UPLOAD_CHUNK_BYTES } from "@/lib/storage/chunking";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string; fileId: string; chunkIndex: string }> };

function areBytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const auth = await authenticateApiKey(request, "transfers:write");
    if (!auth.context) return auth.response;
    const { id, fileId, chunkIndex: chunkIndexText } = await context.params;
    if (!isValidLinkId(id) || !isValidUuid(fileId) || !/^(0|[1-9]\d{0,4})$/.test(chunkIndexText)) {
      return noStoreJson({ error: "Invalid transfer, file, or chunk id." }, { status: 400 });
    }

    const chunkIndex = Number(chunkIndexText);
    const file = await prisma.file.findUnique({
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
    if (!file || file.link_id !== id || file.link.user_id !== auth.context.userId) return noStoreJson({ error: "File not found." }, { status: 404 });
    if (
      file.storage_provider !== "prisma-postgres" || file.storage_status !== "PENDING" ||
      file.link.lifecycle_status !== "PENDING" || file.link.expires_at <= new Date()
    ) return noStoreJson({ error: "This file is no longer accepting uploads." }, { status: 409 });

    const expectedBytes = getExpectedUploadChunkBytes(file.size, chunkIndex);
    if (expectedBytes === null || chunkIndex >= getUploadChunkCount(file.size)) return noStoreJson({ error: "Invalid chunk index." }, { status: 400 });
    const contentType = request.headers.get("content-type")?.toLowerCase().split(";", 1)[0].trim();
    if (contentType !== "application/octet-stream") return noStoreJson({ error: "Send encrypted chunks as application/octet-stream." }, { status: 415 });
    const contentLength = request.headers.get("content-length");
    if (contentLength && Number(contentLength) !== expectedBytes) return noStoreJson({ error: "Chunk size is invalid." }, { status: 400 });

    const limited = await enforceApiRateLimit(request, auth.context, "upload_chunk", 500, 15);
    if (limited) return limited;
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength !== expectedBytes || bytes.byteLength > UPLOAD_CHUNK_BYTES) return noStoreJson({ error: "Chunk size is invalid." }, { status: 400 });

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM files WHERE id = ${fileId} FOR UPDATE`;
      const current = await tx.file.findUnique({
        where: { id: fileId },
        select: {
          id: true,
          link_id: true,
          size: true,
          storage_status: true,
          link: { select: { user_id: true, expires_at: true, lifecycle_status: true } },
        },
      });
      if (
        !current || current.link_id !== id || current.link.user_id !== auth.context!.userId ||
        current.storage_status !== "PENDING" || current.link.lifecycle_status !== "PENDING" ||
        current.link.expires_at <= new Date() || getExpectedUploadChunkBytes(current.size, chunkIndex) !== bytes.byteLength
      ) throw new Error("UPLOAD_NOT_PENDING");

      const inserted = await tx.fileChunk.createMany({
        data: [{ file_id: fileId, chunk_index: chunkIndex, data: bytes }],
        skipDuplicates: true,
      });
      if (inserted.count === 0) {
        const existing = await tx.fileChunk.findUnique({
          where: { file_id_chunk_index: { file_id: fileId, chunk_index: chunkIndex } },
          select: { data: true },
        });
        if (!existing || !areBytesEqual(existing.data, bytes)) throw new Error("CHUNK_CONFLICT");
      }
    }, { maxWait: 5_000, timeout: 10_000 });

    return noStoreJson({ success: true, transferId: id, fileId, chunkIndex });
  } catch (error) {
    if (error instanceof Error && error.message === "UPLOAD_NOT_PENDING") return noStoreJson({ error: "This file is no longer accepting uploads." }, { status: 409 });
    if (error instanceof Error && error.message === "CHUNK_CONFLICT") return noStoreJson({ error: "A different payload already exists for this chunk." }, { status: 409 });
    console.error("API encrypted chunk upload failed:", error);
    return noStoreJson({ error: "Unable to store this encrypted chunk." }, { status: 503 });
  }
}
