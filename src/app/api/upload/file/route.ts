import { NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getClientIp, isSameOrigin, noStoreJson } from "@/lib/security";
import { checkRateLimit } from "@/lib/rate-limit";
import { createStorageProvider } from "@/lib/storage/provider";
import { getBlobPath, isValidCiphertextSize, isValidEncryptionMetadata, isValidMimeType, MAX_FILES_PER_TRANSFER, sanitizeFilename } from "@/lib/storage/validation";

export const runtime = "nodejs";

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
      if (!link || link.user_id !== user.id || link.expires_at <= new Date() || link.lifecycle_status !== "ACTIVE") throw new Error("TRANSFER_UNAVAILABLE");

      const fileCount = await tx.file.count({ where: { link_id: linkId } });
      if (fileCount >= MAX_FILES_PER_TRANSFER) throw new Error("FILE_LIMIT");

      const id = crypto.randomUUID();
      const storagePath = getBlobPath(linkId, id);
      return tx.file.create({
        data: {
          id,
          link_id: linkId,
          original_name: originalName,
          size,
          storage_path: storagePath,
          storage_provider: "vercel-blob",
          storage_status: "PENDING",
          salt,
          iv,
        },
        select: { id: true, storage_path: true, size: true },
      });
    });

    return noStoreJson({ success: true, fileId: file.id, pathname: file.storage_path, size: file.size });
  } catch (error) {
    if (error instanceof Error && error.message === "TRANSFER_UNAVAILABLE") {
      return noStoreJson({ error: "Transfer is unavailable." }, { status: 404 });
    }
    if (error instanceof Error && error.message === "FILE_LIMIT") {
      return noStoreJson({ error: "A transfer can contain at most 10 files." }, { status: 400 });
    }
    console.error("File metadata creation failed:", error);
    return noStoreJson({ error: "Unable to prepare the file upload." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid request origin" }, { status: 403 });
    const user = await getUser();
    if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json();
    const fileId = typeof body?.fileId === "string" ? body.fileId : "";
    const pathname = typeof body?.pathname === "string" ? body.pathname : "";
    if (!fileId || !pathname) return noStoreJson({ error: "Invalid upload completion." }, { status: 400 });

    const file = await prisma.file.findUnique({
      where: { id: fileId },
      select: {
        id: true,
        size: true,
        storage_provider: true,
        storage_path: true,
        link: { select: { user_id: true } },
      },
    });
    if (!file || file.link.user_id !== user.id || file.storage_provider !== "vercel-blob" || file.storage_path !== pathname) {
      return noStoreJson({ error: "Upload is not authorized." }, { status: 403 });
    }

    const blob = await createStorageProvider().head(pathname);
    if (blob.pathname !== pathname || blob.size !== file.size) {
      return noStoreJson({ error: "Uploaded object did not pass integrity checks." }, { status: 409 });
    }

    await prisma.file.update({
      where: { id: file.id },
      data: { storage_url: blob.url, storage_status: "AVAILABLE" },
    });
    return noStoreJson({ success: true });
  } catch (error) {
    console.error("Upload completion failed:", error);
    return noStoreJson({ error: "Unable to verify the uploaded object." }, { status: 503 });
  }
}
import crypto from "node:crypto";
