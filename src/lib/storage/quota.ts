export const DEFAULT_FILE_STORAGE_QUOTA_BYTES = 1_000_000_000;
export const DEFAULT_DATABASE_STORAGE_QUOTA_BYTES = 2_000_000_000;
export const STORAGE_WARNING_PERCENT = 80;

function positiveSafeInteger(value: string | undefined, fallback: number): number {
  if (!value || !/^\d+$/.test(value)) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function getFileStorageQuotaBytes(): number {
  return positiveSafeInteger(process.env.FILE_STORAGE_QUOTA_BYTES, DEFAULT_FILE_STORAGE_QUOTA_BYTES);
}

export function getDatabaseStorageQuotaBytes(): number {
  return positiveSafeInteger(process.env.DATABASE_STORAGE_QUOTA_BYTES, DEFAULT_DATABASE_STORAGE_QUOTA_BYTES);
}

export function getStorageUsageStatus(usedBytes: number, quotaBytes: number) {
  const normalizedUsedBytes = Number.isFinite(usedBytes) ? Math.max(0, Math.floor(usedBytes)) : 0;
  const normalizedQuotaBytes = Number.isSafeInteger(quotaBytes) && quotaBytes > 0 ? quotaBytes : 1;
  const usedPercent = Math.min(100, Math.round((normalizedUsedBytes / normalizedQuotaBytes) * 100));

  return {
    usedBytes: normalizedUsedBytes,
    quotaBytes: normalizedQuotaBytes,
    remainingBytes: Math.max(0, normalizedQuotaBytes - normalizedUsedBytes),
    usedPercent,
    warning: normalizedUsedBytes >= (normalizedQuotaBytes * STORAGE_WARNING_PERCENT) / 100,
    exceeded: normalizedUsedBytes >= normalizedQuotaBytes,
  };
}

export function canReserveFileStorage(usedBytes: number, requestedBytes: number, quotaBytes: number): boolean {
  return Number.isSafeInteger(usedBytes) && usedBytes >= 0 &&
    Number.isSafeInteger(requestedBytes) && requestedBytes > 0 &&
    Number.isSafeInteger(quotaBytes) && quotaBytes > 0 &&
    usedBytes <= quotaBytes && requestedBytes <= quotaBytes - usedBytes;
}
