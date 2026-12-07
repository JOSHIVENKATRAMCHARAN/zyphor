// Keep each upload request below Vercel Functions' default request-body limit.
export const UPLOAD_CHUNK_BYTES = 3 * 1024 * 1024;

export function getUploadChunkCount(size: number): number {
  return Math.ceil(size / UPLOAD_CHUNK_BYTES);
}

export function getExpectedUploadChunkBytes(size: number, chunkIndex: number): number | null {
  if (!Number.isSafeInteger(size) || size <= 0 || !Number.isSafeInteger(chunkIndex) || chunkIndex < 0) {
    return null;
  }

  const start = chunkIndex * UPLOAD_CHUNK_BYTES;
  if (start >= size) return null;
  return Math.min(UPLOAD_CHUNK_BYTES, size - start);
}
