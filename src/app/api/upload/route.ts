import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, isSameOrigin, isValidLinkId, noStoreJson } from "@/lib/security";
import { verifyTurnstile } from "@/lib/turnstile";
import { assertBlobUploadConfigured } from "@/lib/storage/vercel-blob";
import { MAX_DOWNLOADS } from "@/lib/storage/validation";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    if (!isSameOrigin(request)) {
      return noStoreJson({ success: false, error: "Invalid request origin" }, { status: 403 });
    }

    const user = await getUser();
    if (!user) {
      return noStoreJson({ success: false, error: "Unauthorized. Sign in to upload files." }, { status: 401 });
    }

    const allowed = await checkRateLimit(`${getClientIp(request)}:${user.id}`, "upload_attempt", 20, 15);
    if (!allowed) {
      return noStoreJson({ success: false, error: "Too many uploads. Please try again later." }, { status: 429 });
    }

    const body = await request.json();
    if (!await verifyTurnstile(body?.turnstileToken, request)) {
      return noStoreJson({ success: false, error: "CAPTCHA validation failed. Please retry." }, { status: 403 });
    }

    const maxDownloads = body?.burnAfterDownload === true ? 1 : body?.maxDownloads;
    if (!Number.isSafeInteger(maxDownloads) || maxDownloads < 0 || maxDownloads > MAX_DOWNLOADS) {
      return noStoreJson({ success: false, error: "Invalid download limit." }, { status: 400 });
    }
    if (typeof body?.allowSave !== "boolean" || typeof body?.authRequired !== "boolean") {
      return noStoreJson({ success: false, error: "Invalid transfer settings." }, { status: 400 });
    }

    const customLinkId = typeof body?.customLinkId === "string" && body.customLinkId.length ? body.customLinkId : null;
    if (customLinkId && !isValidLinkId(customLinkId)) {
      return noStoreJson({ success: false, error: "Custom link can only contain letters, numbers, and hyphens." }, { status: 400 });
    }

    // Fail before creating metadata if the private storage provider is missing.
    assertBlobUploadConfigured();

    const linkId = customLinkId || crypto.randomBytes(12).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.link.create({
      data: {
        id: linkId,
        user_id: user.id,
        expires_at: expiresAt,
        max_downloads: maxDownloads,
        allow_save: body.allowSave ? 1 : 0,
        auth_required: body.authRequired ? 1 : 0,
        burn_after_download: body.burnAfterDownload === true,
      },
    });

    return noStoreJson({ success: true, linkId });
  } catch (error) {
    console.error("Upload initialization failed:", error);
    if (error instanceof Error && "status" in error && typeof error.status === "number") {
      return noStoreJson({ success: false, error: error.message }, { status: error.status });
    }
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      return noStoreJson({ success: false, error: "That custom link is already taken." }, { status: 409 });
    }
    return noStoreJson({ success: false, error: "Unable to start the upload." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    if (!isSameOrigin(request)) {
      return noStoreJson({ error: "Invalid request origin" }, { status: 403 });
    }
    const user = await getUser();
    if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });

    const payload = await request.json().catch(() => ({}));
    const linkId = typeof payload?.linkId === "string" ? payload.linkId : "";
    if (!isValidLinkId(linkId)) return noStoreJson({ error: "Invalid link id" }, { status: 400 });

    const link = await prisma.link.findUnique({
      where: { id: linkId },
      select: {
        id: true,
        user_id: true,
        created_at: true,
        files: { select: { storage_provider: true, storage_path: true } },
      },
    });
    if (!link || link.user_id !== user.id || Date.now() - link.created_at.getTime() > 30 * 60 * 1000 || link.files.some((file) => file.storage_provider !== "vercel-blob")) {
      return noStoreJson({ error: "Forbidden" }, { status: 403 });
    }

    await prisma.link.updateMany({ where: { id: linkId, user_id: user.id }, data: { lifecycle_status: "EXPIRING" } });
    const { createStorageProvider } = await import("@/lib/storage/provider");
    const storage = createStorageProvider();
    for (const file of link.files) {
      if (file.storage_provider === "vercel-blob" && file.storage_path.startsWith("uploads/")) {
        await storage.delete(file.storage_path);
      }
    }
    await prisma.link.delete({ where: { id: linkId } });
    return noStoreJson({ success: true });
  } catch (error) {
    console.error("Upload cleanup failed:", error);
    return noStoreJson({ error: "Unable to clean up the unfinished transfer." }, { status: 503 });
  }
}
