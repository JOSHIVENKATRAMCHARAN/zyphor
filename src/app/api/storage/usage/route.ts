import { NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });

    const allowed = await checkRateLimit(`${getClientIp(request)}:${user.id}`, "storage_usage", 60, 5);
    if (!allowed) return noStoreJson({ error: "Rate limit exceeded" }, { status: 429 });

    const usage = await prisma.file.aggregate({
      where: {
        storage_provider: { in: ["prisma-postgres", "postgres-legacy"] },
        storage_status: { in: ["PENDING", "AVAILABLE", "LEGACY"] },
        link: { user_id: user.id },
      },
      _count: { _all: true },
      _sum: { size: true },
    });

    return noStoreJson({ provider: "prisma-postgres", files: usage._count._all, bytes: usage._sum.size ?? 0 });
  } catch (error) {
    console.error("Storage usage query failed:", error);
    return noStoreJson({ error: "Unable to read storage usage." }, { status: 503 });
  }
}
