import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isBlobStorageConfigured } from "@/lib/storage/vercel-blob";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const storageConfigured = isBlobStorageConfigured();
    const uploadCallbacksConfigured = Boolean(process.env.BLOB_WEBHOOK_PUBLIC_KEY);
    const ready = storageConfigured && uploadCallbacksConfigured;
    return NextResponse.json(
      {
        status: ready ? "ok" : "degraded",
        database: "ok",
        privateStorage: storageConfigured ? "configured" : "missing",
        signedUploadCallbacks: uploadCallbacksConfigured ? "configured" : "missing",
      },
      { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { status: "unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
