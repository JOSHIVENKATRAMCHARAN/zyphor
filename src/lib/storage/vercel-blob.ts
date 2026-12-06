import { del, get, head, list, type ListBlobResultBlob } from "@vercel/blob";
import { StorageError, type StorageObject, type StorageProvider } from "./types";

const RETRIES = 3;

function errorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error)) return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

function isRetryable(error: unknown): boolean {
  const status = errorStatus(error);
  if (status !== undefined) return status === 408 || status === 429 || status >= 500;
  return error instanceof TypeError || (error instanceof Error && /network|fetch|timeout|socket/i.test(error.message));
}

async function withRetry<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === RETRIES - 1 || !isRetryable(error)) break;
      await new Promise((resolve) => setTimeout(resolve, 150 * 2 ** attempt));
    }
  }

  const status = errorStatus(lastError);
  throw new StorageError("Vercel Blob request failed.", status && status >= 400 && status < 600 ? status : 503, {
    cause: lastError,
  });
}

export function isBlobStorageConfigured(): boolean {
  const hasOidc = Boolean(process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID);
  return hasOidc || Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export function assertBlobStorageConfigured(): void {
  if (!isBlobStorageConfigured()) {
    throw new StorageError("Private Vercel Blob storage is not configured.", 503);
  }
}

export function assertBlobUploadConfigured(): void {
  assertBlobStorageConfigured();
  if (!process.env.BLOB_WEBHOOK_PUBLIC_KEY) {
    throw new StorageError("Signed Vercel Blob upload verification is not configured.", 503);
  }
}

function toStorageObject(blob: ListBlobResultBlob): StorageObject {
  return {
    pathname: blob.pathname,
    url: blob.url,
    downloadUrl: blob.downloadUrl,
    contentType: "application/octet-stream",
    size: blob.size,
    etag: blob.etag,
    uploadedAt: blob.uploadedAt,
  };
}

export const vercelBlobStorage: StorageProvider = {
  async head(pathname) {
    assertBlobStorageConfigured();
    return withRetry(async () => {
      const blob = await head(pathname);
      return {
        pathname: blob.pathname,
        url: blob.url,
        downloadUrl: blob.downloadUrl,
        contentType: blob.contentType,
        size: blob.size,
        etag: blob.etag,
        uploadedAt: blob.uploadedAt,
      };
    });
  },

  async get(pathname) {
    assertBlobStorageConfigured();
    return withRetry(async () => {
      const result = await get(pathname, { access: "private" });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      return {
        body: result.stream,
        contentType: result.blob.contentType || "application/octet-stream",
        contentLength: result.blob.size,
        etag: result.blob.etag,
      };
    });
  },

  async delete(pathname) {
    assertBlobStorageConfigured();
    try {
      await withRetry(() => del(pathname));
    } catch (error) {
      if (errorStatus(error) !== 404) throw error;
    }
  },

  async list(prefix, cursor) {
    assertBlobStorageConfigured();
    return withRetry(async () => {
      const result = await list({ prefix, cursor, limit: 1000 });
      return {
        objects: result.blobs.map(toStorageObject),
        cursor: result.cursor,
        hasMore: result.hasMore,
      };
    });
  },
};
