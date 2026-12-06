export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILES_PER_TRANSFER = 10;
export const MAX_DOWNLOADS = 1000;
export const BLOB_PREFIX = "uploads/";

export function sanitizeFilename(value: unknown): string | null {
  if (typeof value !== "string") return null;

  const normalized = value
    .normalize("NFC")
    .replace(/[\\/\u0000-\u001f\u007f]/g, "_")
    .replace(/\.{2,}/g, ".")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 255);

  return normalized || null;
}

export function isValidCiphertextSize(size: unknown): size is number {
  return Number.isSafeInteger(size) && Number(size) > 0 && Number(size) <= MAX_FILE_BYTES + 1024;
}

export function isValidEncryptionMetadata(salt: unknown, iv: unknown): boolean {
  if (typeof salt !== "string" || typeof iv !== "string") return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(salt) || !/^[A-Za-z0-9+/]+={0,2}$/.test(iv)) return false;

  try {
    return Buffer.from(salt, "base64").length === 16 && Buffer.from(iv, "base64").length === 12;
  } catch {
    return false;
  }
}

export function isValidMimeType(value: unknown): value is string {
  return typeof value === "string" && value.length <= 127 && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(value);
}

export function getBlobPath(linkId: string, fileId: string): string {
  return `${BLOB_PREFIX}${linkId}/${fileId}.enc`;
}
