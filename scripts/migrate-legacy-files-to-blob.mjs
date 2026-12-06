import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { head, put } from "@vercel/blob";

try {
  process.loadEnvFile(".env");
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL before running the legacy storage migration.");
if (!(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID))) {
  throw new Error("Configure access to a private Vercel Blob store before running the legacy storage migration.");
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const prefix = "uploads/";
let migrated = 0;
let cursor;

function getPath(linkId, fileId) {
  return `${prefix}${linkId}/${fileId}.enc`;
}

async function findExistingBlob(pathname) {
  try {
    return await head(pathname);
  } catch (error) {
    if (error && typeof error === "object" && "status" in error && error.status === 404) return null;
    throw error;
  }
}

try {
  while (true) {
    const file = await prisma.file.findFirst({
      where: {
        storage_provider: "postgres-legacy",
        storage_status: "LEGACY",
        data: { not: null },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      select: { id: true, link_id: true, size: true, data: true },
      orderBy: { id: "asc" },
    });
    if (!file) break;
    cursor = file.id;

    const bytes = file.data && new Uint8Array(file.data);
    if (!bytes || bytes.byteLength !== file.size) {
      throw new Error(`Legacy file ${file.id} has missing or inconsistent byte data; no row was changed.`);
    }

    const pathname = getPath(file.link_id, file.id);
    let blob = await findExistingBlob(pathname);
    if (!blob) {
      try {
        await put(pathname, bytes, {
          access: "private",
          addRandomSuffix: false,
          allowOverwrite: false,
          contentType: "application/octet-stream",
          cacheControlMaxAge: 60,
        });
      } catch (error) {
        // A concurrent rerun may have completed the same immutable path.
        blob = await findExistingBlob(pathname);
        if (!blob) throw error;
      }
      if (!blob) blob = await findExistingBlob(pathname);
    }
    if (!blob || blob.size !== file.size) {
      throw new Error(`Blob size mismatch for legacy file ${file.id}; no row was changed.`);
    }

    await prisma.file.update({
      where: { id: file.id },
      data: {
        storage_path: pathname,
        storage_url: blob.url,
        storage_provider: "vercel-blob",
        storage_status: "AVAILABLE",
      },
    });
    migrated += 1;
    console.log(`Migrated ${migrated} legacy file record(s).`);
  }

  console.log(`Completed. Migrated ${migrated} file record(s); PostgreSQL bytes were retained for verification.`);
} finally {
  await prisma.$disconnect();
}
