import { NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security";
import { getDatabaseStorageQuotaBytes, getFileStorageQuotaBytes, getStorageUsageStatus } from "@/lib/storage/quota";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });

    const allowed = await checkRateLimit(`${getClientIp(request)}:${user.id}`, "storage_usage", 60, 5);
    if (!allowed) return noStoreJson({ error: "Rate limit exceeded" }, { status: 429 });

    const [accountUsage, workspaceUsage, databaseSize] = await Promise.all([
      prisma.file.aggregate({
        where: {
          storage_provider: "prisma-postgres",
          storage_status: { in: ["PENDING", "AVAILABLE"] },
          link: { user_id: user.id },
        },
        _count: { _all: true },
        _sum: { size: true },
      }),
      prisma.file.aggregate({
        where: {
          storage_provider: "prisma-postgres",
          storage_status: { in: ["PENDING", "AVAILABLE"] },
        },
        _count: { _all: true },
        _sum: { size: true },
      }),
      prisma.$queryRaw<{ bytes: bigint }[]>`
        SELECT pg_database_size(current_database()) AS bytes
      `,
    ]);

    const accountBytes = accountUsage._sum.size ?? 0;
    const fileBytes = workspaceUsage._sum.size ?? 0;
    const databaseBytes = Number(databaseSize[0]?.bytes ?? 0);

    return noStoreJson({
      provider: "prisma-postgres",
      files: accountUsage._count._all,
      bytes: accountBytes,
      account: { files: accountUsage._count._all, bytes: accountBytes },
      workspace: {
        files: workspaceUsage._count._all,
        ...getStorageUsageStatus(fileBytes, getFileStorageQuotaBytes()),
      },
      database: getStorageUsageStatus(databaseBytes, getDatabaseStorageQuotaBytes()),
    });
  } catch (error) {
    console.error("Storage usage query failed:", error);
    return noStoreJson({ error: "Unable to read storage usage." }, { status: 503 });
  }
}
