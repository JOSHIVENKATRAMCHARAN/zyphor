import { NextRequest } from "next/server";
import { authenticateApiKey, enforceApiRateLimit } from "@/lib/api-key-auth";
import { prisma } from "@/lib/db";
import { isValidLinkId, noStoreJson } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authenticateApiKey(request, "transfers:write");
    if (!auth.context) return auth.response;
    const limited = await enforceApiRateLimit(request, auth.context, "transfer_finalize", 30, 15);
    if (limited) return limited;

    const { id } = await context.params;
    if (!isValidLinkId(id)) return noStoreJson({ error: "Invalid transfer id." }, { status: 400 });
    const status = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM links WHERE id = ${id} FOR UPDATE`;
      const transfer = await tx.link.findUnique({
        where: { id },
        select: { id: true, user_id: true, expires_at: true, lifecycle_status: true },
      });
      if (!transfer || transfer.user_id !== auth.context!.userId) throw new Error("TRANSFER_NOT_FOUND");
      if (transfer.lifecycle_status === "ACTIVE") return "ACTIVE";
      if (transfer.lifecycle_status !== "PENDING" || transfer.expires_at <= new Date()) throw new Error("TRANSFER_NOT_PENDING");

      const files = await tx.file.findMany({ where: { link_id: id }, select: { storage_status: true } });
      if (files.length === 0 || files.some((file) => file.storage_status !== "AVAILABLE")) throw new Error("FILES_NOT_READY");
      await tx.link.update({ where: { id }, data: { lifecycle_status: "ACTIVE" } });
      return "ACTIVE";
    }, { maxWait: 5_000, timeout: 10_000 });

    return noStoreJson({
      success: true,
      transferId: id,
      status,
      shareUrl: new URL(`/${encodeURIComponent(id)}`, request.nextUrl.origin).toString(),
      encryption: "Append the client-side password as a URL fragment (#password); never send it to the API.",
    });
  } catch (error) {
    if (error instanceof Error && error.message === "TRANSFER_NOT_FOUND") return noStoreJson({ error: "Transfer not found." }, { status: 404 });
    if (error instanceof Error && error.message === "TRANSFER_NOT_PENDING") return noStoreJson({ error: "Transfer is expired or cannot be finalized." }, { status: 409 });
    if (error instanceof Error && error.message === "FILES_NOT_READY") return noStoreJson({ error: "Upload all files and complete each file before finalizing the transfer." }, { status: 409 });
    console.error("API transfer finalization failed:", error);
    return noStoreJson({ error: "Unable to finalize this transfer." }, { status: 503 });
  }
}
