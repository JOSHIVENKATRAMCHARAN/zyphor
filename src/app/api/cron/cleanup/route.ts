import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { cleanupExpiredStorage } from "@/lib/storage/cleanup";

export const runtime = "nodejs";
export const maxDuration = 60;

function hasValidCronSecret(request: NextRequest): boolean {
  const expected = process.env.CRON_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && crypto.timingSafeEqual(expectedBytes, suppliedBytes);
}

export async function GET(request: NextRequest) {
  if (!hasValidCronSecret(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const result = await cleanupExpiredStorage(new Date(), 20);
    return NextResponse.json({ success: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Scheduled storage cleanup failed:", error);
    return NextResponse.json({ error: "Storage cleanup failed" }, { status: 503 });
  }
}
