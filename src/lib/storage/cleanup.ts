import { prisma } from "@/lib/db";

const SIGNAL_RETENTION_MS = 24 * 60 * 60 * 1000;
const STALE_PENDING_UPLOAD_MS = 24 * 60 * 60 * 1000;

export async function cleanupExpiredStorage(now = new Date(), limit = 100) {
  const stalePendingCutoff = new Date(now.getTime() - STALE_PENDING_UPLOAD_MS);
  const expiredLinks = await prisma.link.findMany({
    where: {
      lifecycle_status: { in: ["ACTIVE", "EXPIRING", "BURNED", "PENDING"] },
      OR: [
        { lifecycle_status: "EXPIRING" },
        { expires_at: { lte: now } },
        { burn_after_download: true, current_downloads: { gt: 0 } },
        { lifecycle_status: "PENDING", created_at: { lte: stalePendingCutoff } },
      ],
      download_reservations: { none: { expires_at: { gt: now }, completed_at: null } },
    },
    select: { id: true },
    orderBy: { expires_at: "asc" },
    take: limit,
  });

  let deletedLinks = 0;
  let failedLinks = 0;
  for (const link of expiredLinks) {
    try {
      const claimed = await prisma.link.updateMany({
        where: {
          id: link.id,
          lifecycle_status: { in: ["ACTIVE", "EXPIRING", "BURNED", "PENDING"] },
          OR: [
            { lifecycle_status: "EXPIRING" },
            { expires_at: { lte: now } },
            { burn_after_download: true, current_downloads: { gt: 0 } },
            { lifecycle_status: "PENDING", created_at: { lte: stalePendingCutoff } },
          ],
          download_reservations: { none: { expires_at: { gt: now }, completed_at: null } },
        },
        data: { lifecycle_status: "EXPIRING" },
      });
      if (claimed.count === 0) continue;

      const deleted = await prisma.link.deleteMany({
        where: { id: link.id, lifecycle_status: "EXPIRING" },
      });
      if (deleted.count > 0) deletedLinks += 1;
    } catch (error) {
      failedLinks += 1;
      console.error("Postgres file cleanup failed for a link:", error);
    }
  }

  const expiredReservations = await prisma.downloadReservation.deleteMany({
    where: { expires_at: { lte: now } },
  });
  const expiredRateLimits = await prisma.rateLimit.deleteMany({
    where: { expires_at: { lte: now } },
  });
  const staleSignals = await prisma.signal.deleteMany({
    where: { created_at: { lte: new Date(now.getTime() - SIGNAL_RETENTION_MS) } },
  });

  const stalePendingFiles = await prisma.file.findMany({
    where: {
      storage_provider: "prisma-postgres",
      storage_status: "PENDING",
      created_at: { lte: stalePendingCutoff },
    },
    select: { id: true },
    orderBy: { created_at: "asc" },
    take: Math.min(Math.max(limit, 1) * 10, 500),
  });
  const deletedPendingFiles = stalePendingFiles.length === 0
    ? 0
    : (await prisma.file.deleteMany({
        where: {
          id: { in: stalePendingFiles.map(({ id }) => id) },
          storage_provider: "prisma-postgres",
          storage_status: "PENDING",
          created_at: { lte: stalePendingCutoff },
        },
      })).count;

  return {
    deletedLinks,
    failedLinks,
    expiredReservations: expiredReservations.count,
    expiredRateLimits: expiredRateLimits.count,
    staleSignals: staleSignals.count,
    deletedPendingFiles,
  };
}
