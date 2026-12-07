import { NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, isSameOrigin, isValidUuid, noStoreJson } from "@/lib/security";
import { getExpectedUploadChunkBytes, getUploadChunkCount, UPLOAD_CHUNK_BYTES } from "@/lib/storage/chunking";
import { isValidCiphertextSize, isValidEncryptionMetadata, isValidMimeType, MAX_FILES_PER_TRANSFER, sanitizeFilename } from "@/lib/storage/validation";
import {
  canReserveFileStorage,
  getDatabaseStorageQuotaBytes,
  getFileStorageQuotaBytes,
} from "@/lib/storage/quota";

export const runtime = "nodejs";

type ChunkSummary = { chunk_index: number; byte_length: number };

function areBytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function hasCompleteChunks(chunks: ChunkSummary[], size: number): boolean {
  const count = getUploadChunkCount(size);
  return chunks.length === count && chunks.every((chunk, index) =>
    chunk.chunk_index === index && chunk.byte_length === getExpectedUploadChunkBytes(size, index),
  );
}

export async function POST(request: NextRequest) {
  try {
    if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid request origin" }, { status: 403 });
    const user = await getUser();
    if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json();
    const linkId = typeof body?.linkId === "string" ? body.linkId : "";
    const originalName = sanitizeFilename(body?.originalName);
    const size = body?.size;
    const salt = body?.salt;
    const iv = body?.iv;
    const mimeType = body?.mimeType;
    if (!linkId || !originalName || !isValidCiphertextSize(size) || !isValidEncryptionMetadata(salt, iv) || !isValidMimeType(mimeType)) {
      return noStoreJson({ error: "Invalid file metadata." }, { status: 400 });
    }

    const allowed = await checkRateLimit(`${getClientIp(request)}:${user.id}`, "upload_file_metadata", 100, 15);
    if (!allowed) return noStoreJson({ error: "Too many upload requests." }, { status: 429 });

    const file = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM links WHERE id = ${linkId} FOR UPDATE`;
      const link = await tx.link.findUnique({ where: { id: linkId } });
      if (!link || link.user_id !== user.id || link.expires_at <= new Date() || link.lifecycle_status !== "ACTIVE") {
        throw new Error("TRANSFER_UNAVAILABLE");
      }

      const fileCount = await tx.file.count({ where: { link_id: linkId } });
      if (fileCount >= MAX_FILES_PER_TRANSFER) throw new Error("FILE_LIMIT");

      // Serialize new reservations so concurrent uploads cannot all pass on the
      // same remaining capacity. The query returns a boolean, not PostgreSQL void.
      await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_advisory_xact_lock(hashtext('zyphor-file-storage-quota')::bigint) IS NULL AS locked
      `;
      const fileUsage = await tx.file.aggregate({
        where: {
          storage_provider: "prisma-postgres",
          storage_status: { in: ["PENDING", "AVAILABLE"] },
        },
        _sum: { size: true },
      });
      const reservedFileBytes = fileUsage._sum.size ?? 0;
      const fileQuotaBytes = getFileStorageQuotaBytes();
      const databaseQuotaBytes = getDatabaseStorageQuotaBytes();
      const databaseSize = await tx.$queryRaw<{ bytes: bigint }[]>`
        SELECT pg_database_size(current_database()) AS bytes
      `;
      const databaseBytes = Number(databaseSize[0]?.bytes ?? 0);
      const projectedDatabaseBytes = databaseBytes + Math.ceil(size * 1.1);

      if (
        !canReserveFileStorage(reservedFileBytes, size, fileQuotaBytes) ||
        projectedDatabaseBytes > databaseQuotaBytes ||
        databaseBytes >= databaseQuotaBytes
      ) {
        throw new Error("STORAGE_QUOTA_EXCEEDED");
      }

      return tx.file.create({
        data: {
          id: crypto.randomUUID(),
          link_id: linkId,
          original_name: originalName,
          size,
          storage_provider: "prisma-postgres",
          storage_status: "PENDING",
          salt,
          iv,
        },
        select: { id: true, size: true },
      });
    });

    return noStoreJson({ success: true, fileId: file.id, size: file.size, chunkSize: UPLOAD_CHUNK_BYTES });
  } catch (error) {
    if (error instanceof Error && error.message === "TRANSFER_UNAVAILABLE") {
      return noStoreJson({ error: "Transfer is unavailable." }, { status: 404 });
    }
    if (error instanceof Error && error.message === "FILE_LIMIT") {
      return noStoreJson({ error: "A transfer can contain at most 10 files." }, { status: 400 });
    }
    if (error instanceof Error && error.message === "STORAGE_QUOTA_EXCEEDED") {
      return noStoreJson({ error: "Shared file storage is at its limit. Remove older transfers and try again." }, { status: 507 });
    }
    console.error("File metadata creation failed:", error);
    return noStoreJson({ error: "Unable to prepare the file upload." }, { status: 503 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid request origin" }, { status: 403 });
    const user = await getUser();
    if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });

    const url = new URL(request.url);
    const fileId = url.searchParams.get("fileId") || "";
    const chunkIndexText = url.searchParams.get("chunkIndex") || "";
    if (!isValidUuid(fileId) || !/^(0|[1-9]\d*)$/.test(chunkIndexText)) {
      return noStoreJson({ error: "Invalid file chunk request." }, { status: 400 });
    }
    const chunkIndex = Number(chunkIndexText);

    const file = await prisma.file.findUnique({
      where: { id: fileId },
      select: {
        id: true,
        size: true,
        storage_provider: true,
        storage_status: true,
        link: { select: { user_id: true, expires_at: true, lifecycle_status: true } },
      },
    });
    if (!file || file.link.user_id !== user.id) return noStoreJson({ error: "Upload is not authorized." }, { status: 403 });
    if (
      file.storage_provider !== "prisma-postgres" ||
      file.storage_status !== "PENDING" ||
      file.link.expires_at <= new Date() ||
      file.link.lifecycle_status !== "ACTIVE"
    ) {
      return noStoreJson({ error: "This upload is no longer accepting chunks." }, { status: 409 });
    }

    const expectedBytes = getExpectedUploadChunkBytes(file.size, chunkIndex);
    if (expectedBytes === null || chunkIndex >= getUploadChunkCount(file.size)) {
      return noStoreJson({ error: "Invalid file chunk index." }, { status: 400 });
    }
    const requestContentType = request.headers.get("content-type")?.toLowerCase().split(";", 1)[0].trim();
    if (requestContentType !== "application/octet-stream") {
      return noStoreJson({ error: "File chunks must be sent as binary data." }, { status: 415 });
    }
    const contentLength = request.headers.get("content-length");
    if (contentLength && Number(contentLength) !== expectedBytes) {
      return noStoreJson({ error: "File chunk size is invalid." }, { status: 400 });
    }

    const allowed = await checkRateLimit(`${getClientIp(request)}:${user.id}`, "upload_file_chunk", 300, 15);
    if (!allowed) return noStoreJson({ error: "Too many file chunks. Please try again later." }, { status: 429 });

    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength !== expectedBytes || bytes.byteLength > UPLOAD_CHUNK_BYTES) {
      return noStoreJson({ error: "File chunk size is invalid." }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM files WHERE id = ${fileId} FOR UPDATE`;
      const current = await tx.file.findUnique({
        where: { id: fileId },
        select: {
          id: true,
          size: true,
          storage_provider: true,
          storage_status: true,
          link: { select: { user_id: true, expires_at: true, lifecycle_status: true } },
        },
      });
      if (
        !current ||
        current.link.user_id !== user.id ||
        current.storage_provider !== "prisma-postgres" ||
        current.storage_status !== "PENDING" ||
        current.link.expires_at <= new Date() ||
        current.link.lifecycle_status !== "ACTIVE" ||
        getExpectedUploadChunkBytes(current.size, chunkIndex) !== bytes.byteLength
      ) {
        throw new Error("UPLOAD_NOT_PENDING");
      }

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

    return noStoreJson({ success: true, chunkIndex });
  } catch (error) {
    if (error instanceof Error && error.message === "UPLOAD_NOT_PENDING") {
      return noStoreJson({ error: "This upload is no longer accepting chunks." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "CHUNK_CONFLICT") {
      return noStoreJson({ error: "A different payload already exists for this file chunk." }, { status: 409 });
    }
    console.error("File chunk upload failed:", error);
    return noStoreJson({ error: "Unable to store this file chunk." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid request origin" }, { status: 403 });
    const user = await getUser();
    if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json();
    const fileId = typeof body?.fileId === "string" ? body.fileId : "";
    if (!isValidUuid(fileId)) return noStoreJson({ error: "Invalid upload completion." }, { status: 400 });

    const completed = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM files WHERE id = ${fileId} FOR UPDATE`;
      const file = await tx.file.findUnique({
        where: { id: fileId },
        select: {
          id: true,
          size: true,
          storage_provider: true,
          storage_status: true,
          link: { select: { user_id: true, expires_at: true, lifecycle_status: true } },
        },
      });
      if (!file || file.link.user_id !== user.id) throw new Error("UPLOAD_NOT_AUTHORIZED");
      if (file.storage_provider !== "prisma-postgres") throw new Error("UPLOAD_NOT_AUTHORIZED");
      if (file.storage_status === "AVAILABLE") return true;
      if (file.storage_status !== "PENDING" || file.link.expires_at <= new Date() || file.link.lifecycle_status !== "ACTIVE") {
        throw new Error("UPLOAD_NOT_PENDING");
      }

      const chunks = await tx.$queryRaw<ChunkSummary[]>`
        SELECT "chunk_index", octet_length("data") AS "byte_length"
        FROM "file_chunks"
        WHERE "file_id" = ${fileId}
        ORDER BY "chunk_index" ASC
      `;
      if (!hasCompleteChunks(chunks, file.size)) throw new Error("UPLOAD_INCOMPLETE");

      await tx.file.update({
        where: { id: fileId },
        data: { storage_status: "AVAILABLE" },
      });
      return true;
    }, { maxWait: 5_000, timeout: 10_000 });

    return noStoreJson({ success: completed });
  } catch (error) {
    if (error instanceof Error && error.message === "UPLOAD_NOT_AUTHORIZED") {
      return noStoreJson({ error: "Upload is not authorized." }, { status: 403 });
    }
    if (error instanceof Error && error.message === "UPLOAD_NOT_PENDING") {
      return noStoreJson({ error: "This upload is no longer accepting chunks." }, { status: 409 });
    }
    if (error instanceof Error && error.message === "UPLOAD_INCOMPLETE") {
      return noStoreJson({ error: "The uploaded file is incomplete." }, { status: 409 });
    }
    console.error("Upload completion failed:", error);
    return noStoreJson({ error: "Unable to verify the uploaded file." }, { status: 503 });
  }
}
