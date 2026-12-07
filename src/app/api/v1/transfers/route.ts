import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { authenticateApiKey, enforceApiRateLimit } from "@/lib/api-key-auth";
import { prisma } from "@/lib/db";
import { noStoreJson, isValidLinkId } from "@/lib/security";
import { getDatabaseStorageQuotaBytes, getFileStorageQuotaBytes, canReserveFileStorage } from "@/lib/storage/quota";
import { MAX_DOWNLOADS, MAX_FILES_PER_TRANSFER, isValidCiphertextSize, isValidEncryptionMetadata, isValidMimeType, sanitizeFilename } from "@/lib/storage/validation";
import { UPLOAD_CHUNK_BYTES } from "@/lib/storage/chunking";

export const runtime = "nodejs";

type InputFile = {
  name: string;
  size: number;
  mimeType: string;
  salt: string;
  iv: string;
};

function validateFiles(value: unknown): InputFile[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_FILES_PER_TRANSFER) return null;
  const files: InputFile[] = [];
  for (const file of value) {
    if (
      !file || typeof file !== "object" ||
      !sanitizeFilename(file.name) ||
      !isValidCiphertextSize(file.size) ||
      !isValidMimeType(file.mimeType) ||
      !isValidEncryptionMetadata(file.salt, file.iv)
    ) return null;
    files.push({
      name: sanitizeFilename(file.name)!,
      size: file.size,
      mimeType: file.mimeType,
      salt: file.salt,
      iv: file.iv,
    });
  }
  return files;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateApiKey(request, "transfers:read");
    if (!auth.context) return auth.response;
    const limited = await enforceApiRateLimit(request, auth.context, "transfer_list", 120, 15);
    if (limited) return limited;

    const params = new URL(request.url).searchParams;
    const limit = Number(params.get("limit") ?? 50);
    const offset = Number(params.get("offset") ?? 0);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 10_000) {
      return noStoreJson({ error: "limit must be 1–100 and offset must be 0–10000." }, { status: 400 });
    }

    const transfers = await prisma.link.findMany({
      where: { user_id: auth.context.userId, lifecycle_status: { in: ["ACTIVE", "PENDING"] } },
      orderBy: { created_at: "desc" },
      skip: offset,
      take: limit + 1,
      select: {
        id: true,
        created_at: true,
        expires_at: true,
        lifecycle_status: true,
        max_downloads: true,
        current_downloads: true,
        allow_save: true,
        auth_required: true,
        burn_after_download: true,
        files: { select: { id: true, original_name: true, size: true, storage_status: true } },
      },
    });
    const hasMore = transfers.length > limit;
    return noStoreJson({ transfers: transfers.slice(0, limit), hasMore, nextOffset: hasMore ? offset + limit : null });
  } catch (error) {
    console.error("API transfer list failed:", error);
    return noStoreJson({ error: "Unable to load transfers." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateApiKey(request, "transfers:write");
    if (!auth.context) return auth.response;
    const limited = await enforceApiRateLimit(request, auth.context, "transfer_create", 30, 15);
    if (limited) return limited;

    const body = await request.json().catch(() => null);
    const files = validateFiles(body?.files);
    if (!files) return noStoreJson({ error: "Provide 1–10 encrypted files with valid name, ciphertext size, MIME type, salt, and IV." }, { status: 400 });

    const maxDownloads = body?.burnAfterDownload === true ? 1 : (body?.maxDownloads ?? 0);
    const expiresInHours = body?.expiresInHours ?? 168;
    if (!Number.isSafeInteger(maxDownloads) || maxDownloads < 0 || maxDownloads > MAX_DOWNLOADS) {
      return noStoreJson({ error: `maxDownloads must be between 0 and ${MAX_DOWNLOADS}; use 0 for unlimited.` }, { status: 400 });
    }
    if (!Number.isSafeInteger(expiresInHours) || expiresInHours < 1 || expiresInHours > 168) {
      return noStoreJson({ error: "expiresInHours must be between 1 and 168." }, { status: 400 });
    }
    for (const option of ["allowSave", "authRequired", "burnAfterDownload"]) {
      if (body?.[option] !== undefined && typeof body[option] !== "boolean") {
        return noStoreJson({ error: `${option} must be a boolean.` }, { status: 400 });
      }
    }

    const alias = typeof body?.alias === "string" && body.alias.trim() ? body.alias.trim() : null;
    if (alias && !isValidLinkId(alias)) return noStoreJson({ error: "alias may only contain 3–64 letters, numbers, and hyphens." }, { status: 400 });
    const linkId = alias || crypto.randomBytes(12).toString("hex");
    const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);
    const totalFileBytes = files.reduce((total, file) => total + file.size, 0);
    if (!Number.isSafeInteger(totalFileBytes)) return noStoreJson({ error: "Total encrypted file size is too large." }, { status: 400 });

    const createdFiles = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_advisory_xact_lock(hashtext('zyphor-file-storage-quota')::bigint) IS NULL AS locked
      `;
      const usage = await tx.file.aggregate({
        where: { storage_provider: "prisma-postgres", storage_status: { in: ["PENDING", "AVAILABLE"] } },
        _sum: { size: true },
      });
      const reservedBytes = usage._sum.size ?? 0;
      const dbSize = await tx.$queryRaw<{ bytes: bigint }[]>`SELECT pg_database_size(current_database()) AS bytes`;
      const databaseBytes = Number(dbSize[0]?.bytes ?? 0);
      const projectedDatabaseBytes = databaseBytes + Math.ceil(totalFileBytes * 1.1);
      if (
        !canReserveFileStorage(reservedBytes, totalFileBytes, getFileStorageQuotaBytes()) ||
        databaseBytes >= getDatabaseStorageQuotaBytes() ||
        projectedDatabaseBytes > getDatabaseStorageQuotaBytes()
      ) throw new Error("STORAGE_QUOTA_EXCEEDED");

      await tx.link.create({
        data: {
          id: linkId,
          user_id: auth.context!.userId,
          expires_at: expiresAt,
          max_downloads: maxDownloads,
          allow_save: body.allowSave === true ? 1 : 0,
          auth_required: body.authRequired === true ? 1 : 0,
          burn_after_download: body.burnAfterDownload === true,
          lifecycle_status: "PENDING",
        },
      });

      return tx.file.createManyAndReturn({
        data: files.map((file) => ({
          id: crypto.randomUUID(),
          link_id: linkId,
          original_name: file.name,
          size: file.size,
          storage_provider: "prisma-postgres",
          storage_status: "PENDING",
          salt: file.salt,
          iv: file.iv,
        })),
        select: { id: true, original_name: true, size: true },
      });
    }, { maxWait: 5_000, timeout: 15_000 });

    return noStoreJson({
      transferId: linkId,
      status: "PENDING",
      expiresAt,
      chunkSize: UPLOAD_CHUNK_BYTES,
      files: createdFiles.map((file) => ({ ...file, chunks: Math.ceil(file.size / UPLOAD_CHUNK_BYTES) })),
      next: "Upload each encrypted file in binary chunks, complete each file, then finalize the transfer.",
    }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "STORAGE_QUOTA_EXCEEDED") {
      return noStoreJson({ error: "Shared file storage is at its limit. Remove older transfers and try again." }, { status: 507 });
    }
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      return noStoreJson({ error: "That alias is already taken." }, { status: 409 });
    }
    console.error("API transfer creation failed:", error);
    return noStoreJson({ error: "Unable to create the transfer." }, { status: 503 });
  }
}
