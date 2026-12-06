import assert from "node:assert/strict";
import test from "node:test";
import { createStorageProvider } from "../provider";
import { isBlobStorageConfigured, vercelBlobStorage } from "../vercel-blob";
import { StorageError } from "../types";
import {
  getBlobPath,
  isValidCiphertextSize,
  isValidEncryptionMetadata,
  isValidMimeType,
  sanitizeFilename,
} from "../validation";

test("filename sanitizer strips path traversal and control characters", () => {
  assert.equal(sanitizeFilename("../secret\\file\n.txt"), "_secret_file_.txt");
  assert.equal(sanitizeFilename("../../"), "_._");
  assert.equal(sanitizeFilename("   "), null);
});

test("encrypted upload size and MIME validation enforce their bounds", () => {
  assert.equal(isValidCiphertextSize(1024), true);
  assert.equal(isValidCiphertextSize(0), false);
  assert.equal(isValidCiphertextSize(Number.MAX_SAFE_INTEGER), false);
  assert.equal(isValidMimeType("application/octet-stream"), true);
  assert.equal(isValidMimeType("text/plain; charset=utf-8"), false);
});

test("encryption metadata requires correctly sized Base64 salt and IV values", () => {
  assert.equal(isValidEncryptionMetadata(Buffer.alloc(16).toString("base64"), Buffer.alloc(12).toString("base64")), true);
  assert.equal(isValidEncryptionMetadata(Buffer.alloc(15).toString("base64"), Buffer.alloc(12).toString("base64")), false);
  assert.equal(isValidEncryptionMetadata(Buffer.alloc(16).toString("base64"), "bad value"), false);
});

test("blob object path stays within the upload namespace", () => {
  assert.equal(getBlobPath("link-id", "file-id"), "uploads/link-id/file-id.enc");
});

test("storage provider selects the Vercel adapter and fails closed without credentials", async () => {
  assert.equal(createStorageProvider(), vercelBlobStorage);

  const envKeys = ["BLOB_READ_WRITE_TOKEN", "VERCEL_OIDC_TOKEN", "BLOB_STORE_ID"] as const;
  const originalValues = envKeys.map((key) => process.env[key]);
  for (const key of envKeys) delete process.env[key];

  try {
    assert.equal(isBlobStorageConfigured(), false);
    await assert.rejects(vercelBlobStorage.get("uploads/link/file.enc"), (error: unknown) =>
      error instanceof StorageError && error.status === 503,
    );
  } finally {
    envKeys.forEach((key, index) => {
      const value = originalValues[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  }
});
