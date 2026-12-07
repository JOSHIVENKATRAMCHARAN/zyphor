import assert from "node:assert/strict";
import test from "node:test";
import {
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
