import assert from "node:assert/strict";
import test from "node:test";
import {
  canReserveFileStorage,
  DEFAULT_DATABASE_STORAGE_QUOTA_BYTES,
  DEFAULT_FILE_STORAGE_QUOTA_BYTES,
  getStorageUsageStatus,
} from "../quota";

test("storage usage reports warning and exhausted states", () => {
  assert.equal(getStorageUsageStatus(799, 1000).warning, false);
  assert.equal(getStorageUsageStatus(800, 1000).warning, true);
  assert.equal(getStorageUsageStatus(1200, 1000).usedPercent, 100);
  assert.equal(getStorageUsageStatus(1200, 1000).exceeded, true);
});

test("file reservations fit within the shared quota without unsafe arithmetic", () => {
  assert.equal(canReserveFileStorage(950, 50, 1000), true);
  assert.equal(canReserveFileStorage(951, 50, 1000), false);
  assert.equal(canReserveFileStorage(Number.MAX_SAFE_INTEGER + 1, 1, 1000), false);
  assert.equal(DEFAULT_FILE_STORAGE_QUOTA_BYTES, 1_000_000_000);
  assert.equal(DEFAULT_DATABASE_STORAGE_QUOTA_BYTES, 2_000_000_000);
});
