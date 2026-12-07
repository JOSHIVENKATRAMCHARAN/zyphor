import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();
  const timestamp = new Date().toISOString();
  try {
    await prisma.$queryRaw`SELECT 1`;
    let fileStorage: "ok" | "unavailable" = "ok";
    try {
      await prisma.$queryRaw`SELECT 1 FROM "file_chunks" LIMIT 0`;
    } catch {
      fileStorage = "unavailable";
    }

    const status = fileStorage === "ok" ? "ok" : "degraded";
    return NextResponse.json(
      {
        status,
        timestamp,
        latencyMs: Date.now() - startedAt,
        checks: { api: "ok", database: "ok", fileStorage },
        storageProvider: "prisma-postgres",
      },
      { status: status === "ok" ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      {
        status: "unavailable",
        timestamp,
        latencyMs: Date.now() - startedAt,
        checks: { api: "ok", database: "unavailable", fileStorage: "unavailable" },
        storageProvider: "prisma-postgres",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
