import { NextRequest } from "next/server";
import { authenticateApiKey, enforceApiRateLimit } from "@/lib/api-key-auth";
import { prisma } from "@/lib/db";
import { isValidLinkId, noStoreJson } from "@/lib/security";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const auth = await authenticateApiKey(request, "transfers:read");
    if (!auth.context) return auth.response;
    const limited = await enforceApiRateLimit(request, auth.context, "transfer_read", 120, 15);
    if (limited) return limited;

    const { id } = await context.params;
    if (!isValidLinkId(id)) return noStoreJson({ error: "Invalid transfer id." }, { status: 400 });
    const transfer = await prisma.link.findFirst({
      where: { id, user_id: auth.context.userId },
      select: {
        id: true,
        created_at: true,
        expires_at: true,
        lifecycle_status: true,
        max_downloads: true,
        current_downloads: true,
        allow_save: true,
        auth_required: true,
        burn_after_download: true,
        files: { select: { id: true, original_name: true, size: true, storage_status: true, created_at: true } },
      },
    });
    if (!transfer) return noStoreJson({ error: "Transfer not found." }, { status: 404 });
    return noStoreJson({ transfer });
  } catch (error) {
    console.error("API transfer read failed:", error);
    return noStoreJson({ error: "Unable to load this transfer." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const auth = await authenticateApiKey(request, "transfers:delete");
    if (!auth.context) return auth.response;
    const limited = await enforceApiRateLimit(request, auth.context, "transfer_delete", 30, 15);
    if (limited) return limited;

    const { id } = await context.params;
    if (!isValidLinkId(id)) return noStoreJson({ error: "Invalid transfer id." }, { status: 400 });
    const transfer = await prisma.link.findFirst({
      where: { id, user_id: auth.context.userId },
      select: { id: true },
    });
    if (!transfer) return noStoreJson({ error: "Transfer not found." }, { status: 404 });

    await prisma.link.updateMany({ where: { id, user_id: auth.context.userId }, data: { lifecycle_status: "EXPIRING" } });
    await prisma.link.deleteMany({ where: { id, user_id: auth.context.userId, lifecycle_status: "EXPIRING" } });
    return noStoreJson({ success: true, transferId: id });
  } catch (error) {
    console.error("API transfer deletion failed:", error);
    return noStoreJson({ error: "Unable to delete this transfer." }, { status: 503 });
  }
}
