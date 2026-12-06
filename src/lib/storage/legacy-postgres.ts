import { prisma } from "@/lib/db";
import { StorageError } from "./types";

/** Read-only bridge for existing shares until their bytes are migrated to Blob. */
export async function getLegacyPostgresObject(fileId: string): Promise<Response> {
  const file = await prisma.file.findUnique({ where: { id: fileId }, select: { data: true } });
  if (!file?.data) throw new StorageError("Legacy file data is unavailable.", 404);

  const bytes = new Uint8Array(file.data);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": bytes.byteLength.toString(),
    },
  });
}
