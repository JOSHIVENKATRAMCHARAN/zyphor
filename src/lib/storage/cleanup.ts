import { prisma } from "@/lib/db";
import { createStorageProvider } from "./provider";
import { BLOB_PREFIX } from "./validation";

const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;
const SIGNAL_RETENTION_MS = 24 * 60 * 60 * 1000;

export async function cleanupExpiredStorage(now = new Date(), limit = 100) {
  const storage = createStorageProvider();
  const expiredLinks = await prisma.link.findMany({
    where: {
      lifecycle_status: { in: ["ACTIVE", "EXPIRING", "BURNED"] },
      OR: [
        { lifecycle_status: "EXPIRING" },
        { expires_at: { lte: now } },
        { burn_after_download: true, current_downloads: { gt: 0 } },
      ],
      download_reservations: { none: { expires_at: { gt: now }, completed_at: null } },
    },
    select: {
      id: true,
      files: { select: { storage_provider: true, storage_path: true } },
    },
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
          lifecycle_status: { in: ["ACTIVE", "EXPIRING", "BURNED"] },
          OR: [
            { lifecycle_status: "EXPIRING" },
            { expires_at: { lte: now } },
            { burn_after_download: true, current_downloads: { gt: 0 } },
          ],
          download_reservations: { none: { expires_at: { gt: now }, completed_at: null } },
        },
        data: { lifecycle_status: "EXPIRING" },
      });
      if (claimed.count === 0) continue;

      const current = await prisma.link.findUnique({
        where: { id: link.id },
        select: { files: { select: { storage_provider: true, storage_path: true } } },
      });
      if (!current) continue;
      for (const file of current.files) {
        if (file.storage_provider === "vercel-blob" && file.storage_path.startsWith(BLOB_PREFIX)) {
          await storage.delete(file.storage_path);
        }
      }
      await prisma.link.deleteMany({ where: { id: link.id, lifecycle_status: "EXPIRING" } });
      deletedLinks += 1;
    } catch (error) {
      failedLinks += 1;
      console.error("Storage cleanup failed for a link:", error);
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

  const orphanedBlobs = await cleanupOrphanedBlobs(now);
  return {
    deletedLinks,
    failedLinks,
    expiredReservations: expiredReservations.count,
    expiredRateLimits: expiredRateLimits.count,
    staleSignals: staleSignals.count,
    orphanedBlobs,
  };
}

async function cleanupOrphanedBlobs(now: Date): Promise<number> {
  const storage = createStorageProvider();
  const state = await prisma.storageCleanupState.findUnique({ where: { id: "orphan-scan" } });
  let cursor = state?.cursor ?? undefined;
  let deleted = 0;
  let pagesScanned = 0;
  do {
    const page = await storage.list(BLOB_PREFIX, cursor);
    const pagePaths = page.objects.map((object) => object.pathname);
    const referencedPaths = new Set(
      (await prisma.file.findMany({
        where: { storage_provider: "vercel-blob", storage_path: { in: pagePaths } },
        select: { storage_path: true },
      })).map((file) => file.storage_path),
    );
    for (const object of page.objects) {
      if (referencedPaths.has(object.pathname)) continue;
      if (now.getTime() - object.uploadedAt.getTime() < ORPHAN_GRACE_MS) continue;
      await storage.delete(object.pathname);
      deleted += 1;
    }
    cursor = page.hasMore ? page.cursor : undefined;
    pagesScanned += 1;
    await prisma.storageCleanupState.upsert({
      where: { id: "orphan-scan" },
      create: { id: "orphan-scan", cursor: cursor ?? null },
      update: { cursor: cursor ?? null },
    });
  } while (cursor && pagesScanned < 2);

  return deleted;
}
