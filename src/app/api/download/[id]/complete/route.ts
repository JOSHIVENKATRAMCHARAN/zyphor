import { NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getClientIp, isSameOrigin, isValidLinkId, isValidUuid, noStoreJson } from "@/lib/security";
import { checkRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid request origin" }, { status: 403 });
    const { id: linkId } = await context.params;
    if (!isValidLinkId(linkId)) return noStoreJson({ error: "Invalid link id" }, { status: 400 });

    const user = await getUser();
    const body = await request.json();
    const reservationId = typeof body?.reservationId === "string" ? body.reservationId : "";
    const succeeded = body?.succeeded;
    if (!isValidUuid(reservationId) || typeof succeeded !== "boolean") {
      return noStoreJson({ error: "Invalid completion request." }, { status: 400 });
    }

    const allowed = await checkRateLimit(`${getClientIp(request)}:${linkId}`, "download_complete", 120, 5);
    if (!allowed) return noStoreJson({ error: "Rate limit exceeded" }, { status: 429 });

    if (!succeeded) {
      const released = await prisma.downloadReservation.deleteMany({
        where: {
          id: reservationId,
          link_id: linkId,
          completed_at: null,
          ...(user?.id ? { OR: [{ user_id: user.id }, { user_id: null }] } : { user_id: null }),
        },
      });
      return noStoreJson({ success: true, released: released.count > 0 });
    }

    const now = new Date();
    const completion = await prisma.$transaction(async (tx) => {
      const links = await tx.$queryRaw<Array<{ id: string; burn_after_download: boolean }>>
        `SELECT id, burn_after_download FROM links WHERE id = ${linkId} FOR UPDATE`;
      if (!links[0]) throw new Error("LINK_NOT_FOUND");

      const reservation = await tx.downloadReservation.findFirst({
        where: {
          id: reservationId,
          link_id: linkId,
          expires_at: { gt: now },
          ...(user?.id ? { OR: [{ user_id: user.id }, { user_id: null }] } : { user_id: null }),
        },
      });
      if (!reservation) throw new Error("RESERVATION_INVALID");
      if (reservation.completed_at) {
        return { burnAfterDownload: links[0].burn_after_download, alreadyCompleted: true };
      }

      await tx.link.update({
        where: { id: linkId },
        data: {
          current_downloads: { increment: 1 },
          ...(links[0].burn_after_download ? { lifecycle_status: "BURNED" } : {}),
        },
      });
      await tx.downloadReservation.update({ where: { id: reservationId }, data: { completed_at: now } });
      await tx.downloadLog.create({
        data: {
          link_id: linkId,
          file_id: reservation.file_id,
          user_id: user?.id ?? null,
          ip_address: getClientIp(request),
          downloaded_at: now,
        },
      });
      return { burnAfterDownload: links[0].burn_after_download, alreadyCompleted: false };
    });

    if (completion.burnAfterDownload && !completion.alreadyCompleted) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`
            DELETE FROM "file_chunks"
            WHERE "file_id" IN (SELECT "id" FROM "files" WHERE "link_id" = ${linkId})
          `;
          await tx.file.updateMany({
            where: { link_id: linkId },
            data: { data: null, storage_status: "SHREDDED" },
          });
        });
      } catch (cleanupError) {
        // The consumed link is already closed by its counter. Scheduled cleanup
        // removes the remaining Postgres rows after any active reservation expires.
        console.error("Burn-after-download cleanup will be retried:", cleanupError);
      }
    }

    return noStoreJson({ success: true, burned: completion.burnAfterDownload, alreadyCompleted: completion.alreadyCompleted });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "LINK_NOT_FOUND" || message === "RESERVATION_INVALID") {
      return noStoreJson({ error: "Download reservation expired or invalid." }, { status: 409 });
    }
    console.error("Download completion failed:", error);
    return noStoreJson({ error: "Unable to complete this download." }, { status: 503 });
  }
}
