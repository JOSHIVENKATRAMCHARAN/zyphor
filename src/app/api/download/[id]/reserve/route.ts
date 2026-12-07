import { NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, isSameOrigin, isValidLinkId, isValidUuid, noStoreJson } from "@/lib/security";
import { getDownloadDenial, isDownloadLimitReached } from "@/lib/download-policy";

export const runtime = "nodejs";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid request origin" }, { status: 403 });
    const { id: linkId } = await context.params;
    if (!isValidLinkId(linkId)) return noStoreJson({ error: "Invalid link id" }, { status: 400 });

    const user = await getUser();
    const body = await request.json();
    const fileId = typeof body?.fileId === "string" ? body.fileId : "";
    if (!isValidUuid(fileId)) return noStoreJson({ error: "Invalid file id" }, { status: 400 });

    const allowed = await checkRateLimit(`${getClientIp(request)}:${linkId}`, "download_reserve", 60, 5);
    if (!allowed) return noStoreJson({ error: "Rate limit exceeded" }, { status: 429 });

    const now = new Date();
    const reservation = await prisma.$transaction(async (tx) => {
      const links = await tx.$queryRaw<Array<{
        id: string;
        expires_at: Date;
        max_downloads: number;
        current_downloads: number;
        auth_required: number;
        burn_after_download: boolean;
        lifecycle_status: string;
      }>>`SELECT id, expires_at, max_downloads, current_downloads, auth_required, burn_after_download, lifecycle_status FROM links WHERE id = ${linkId} FOR UPDATE`;
      const link = links[0];
      if (!link) throw new Error("LINK_EXPIRED");
      const denial = getDownloadDenial(link, Boolean(user?.id), now);
      if (denial) throw new Error(denial);

      const file = await tx.file.findFirst({
        where: {
          id: fileId,
          link_id: linkId,
          OR: [
            { storage_provider: "prisma-postgres", storage_status: "AVAILABLE" },
            { storage_provider: "postgres-legacy", storage_status: "LEGACY" },
          ],
        },
        select: { id: true },
      });
      if (!file) throw new Error("FILE_NOT_FOUND");

      await tx.downloadReservation.deleteMany({ where: { link_id: linkId, expires_at: { lte: now }, completed_at: null } });
      const activeReservations = await tx.downloadReservation.count({
        where: { link_id: linkId, expires_at: { gt: now }, completed_at: null },
      });
      if (isDownloadLimitReached(link.max_downloads, link.current_downloads, activeReservations)) {
        throw new Error("LIMIT_REACHED");
      }

      return tx.downloadReservation.create({
        data: {
          link_id: linkId,
          file_id: fileId,
          user_id: user?.id ?? null,
          expires_at: new Date(now.getTime() + 5 * 60 * 1000),
        },
        select: { id: true, expires_at: true },
      });
    });

    return noStoreJson({ success: true, reservationId: reservation.id, expiresAt: reservation.expires_at.toISOString() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "AUTH_REQUIRED") {
      return noStoreJson({ error: "This transfer requires sign-in before download.", authRequired: true }, { status: 401 });
    }
    if (message === "LINK_EXPIRED" || message === "LIMIT_REACHED") {
      return noStoreJson({ error: message === "LINK_EXPIRED" ? "Link expired" : "Download limit reached" }, { status: 410 });
    }
    if (message === "FILE_NOT_FOUND") return noStoreJson({ error: "File not found in link" }, { status: 404 });
    console.error("Download reservation failed:", error);
    return noStoreJson({ error: "Unable to reserve this download." }, { status: 503 });
  }
}
