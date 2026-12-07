import { NextRequest, NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, isValidLinkId, isValidUuid, noStoreJson } from "@/lib/security";
import { databaseUnavailableMessage, isPrismaDatabaseConnectivityError } from "@/lib/prisma-errors";
import { getPostgresFileStream } from "@/lib/storage/postgres";
import { getDownloadDenial } from "@/lib/download-policy";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: linkId } = await context.params;
    if (!isValidLinkId(linkId)) return noStoreJson({ error: "Invalid link id" }, { status: 400 });

    const link = await prisma.link.findUnique({
      where: { id: linkId },
      select: {
        id: true,
        expires_at: true,
        max_downloads: true,
        current_downloads: true,
        allow_save: true,
        auth_required: true,
        burn_after_download: true,
        lifecycle_status: true,
      },
    });
    if (!link) return noStoreJson({ error: "Link not found" }, { status: 404 });
    const user = await getUser();
    const requiresAuth = link.auth_required === 1;
    const denial = getDownloadDenial(link, Boolean(user?.id));
    if (denial === "AUTH_REQUIRED") {
      return noStoreJson({ error: "This transfer requires sign-in before download.", authRequired: true }, { status: 401 });
    }
    if (denial === "LINK_EXPIRED") return noStoreJson({ error: "Link is unavailable or expired" }, { status: 410 });
    if (denial === "LIMIT_REACHED") {
      return noStoreJson({ error: link.burn_after_download ? "This transfer has already been burned." : "Download limit reached" }, { status: 410 });
    }

    const { searchParams } = new URL(request.url);
    const fileId = searchParams.get("fileId");
    const reservationId = searchParams.get("reservationId");
    if (fileId && !isValidUuid(fileId)) return noStoreJson({ error: "Invalid file id" }, { status: 400 });

    const ip = getClientIp(request);
    const allowed = await checkRateLimit(`${ip}:${linkId}`, fileId ? "download_file" : "download_meta", fileId ? 120 : 240, 5);
    if (!allowed) return noStoreJson({ error: "Rate limit exceeded" }, { status: 429 });

    if (!fileId) {
      const files = await prisma.file.findMany({
        where: { link_id: linkId, storage_status: { in: ["AVAILABLE", "LEGACY"] } },
        select: { id: true, original_name: true, size: true, salt: true, iv: true },
        orderBy: { id: "asc" },
      });
      if (!files.length) return noStoreJson({ error: "No files are available for this transfer." }, { status: 404 });
      return noStoreJson({
        allowSave: link.allow_save,
        authRequired: requiresAuth,
        files: files.map((file) => ({ id: file.id, name: file.original_name, size: file.size, salt: file.salt, iv: file.iv })),
      });
    }

    if (!reservationId || !isValidUuid(reservationId)) {
      return noStoreJson({ error: "A valid download reservation is required." }, { status: 428 });
    }
    const reservation = await prisma.downloadReservation.findFirst({
      where: {
        id: reservationId,
        link_id: linkId,
        file_id: fileId,
        expires_at: { gt: new Date() },
        completed_at: null,
        ...(user?.id ? { OR: [{ user_id: user.id }, { user_id: null }] } : { user_id: null }),
      },
    });
    if (!reservation) return noStoreJson({ error: "Download reservation expired or invalid." }, { status: 409 });

    const file = await prisma.file.findFirst({
      where: { id: fileId, link_id: linkId },
      select: { id: true, size: true, original_name: true, storage_provider: true, storage_status: true },
    });
    if (!file) return noStoreJson({ error: "File not found in link" }, { status: 404 });

    let body: ReadableStream<Uint8Array> | null = null;
    if (
      (file.storage_provider === "prisma-postgres" && file.storage_status === "AVAILABLE") ||
      (file.storage_provider === "postgres-legacy" && file.storage_status === "LEGACY")
    ) {
      body = await getPostgresFileStream(file.id, file.size);
    }

    if (!body) return noStoreJson({ error: "File storage is unavailable." }, { status: 503 });
    const encodedFilename = encodeURIComponent(file.original_name).replace(/['()]/g, escape).replace(/\*/g, "%2A");
    return new NextResponse(body, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodedFilename}`,
        "Content-Length": file.size.toString(),
        "Cache-Control": "private, no-store, max-age=0",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch (error) {
    console.error("Download request failed:", error);
    if (isPrismaDatabaseConnectivityError(error)) {
      return noStoreJson({ error: databaseUnavailableMessage("Download service") }, { status: 503 });
    }
    if (error instanceof Error && "status" in error && typeof error.status === "number") {
      return noStoreJson({ error: error.message }, { status: error.status });
    }
    return noStoreJson({ error: "Internal server error" }, { status: 500 });
  }
}
