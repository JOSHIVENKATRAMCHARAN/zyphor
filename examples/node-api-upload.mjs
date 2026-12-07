import { basename } from "node:path";
import { randomBytes, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";

const baseUrl = (process.env.ZYPHOR_BASE_URL || "https://zyphor-psi.vercel.app").replace(/\/$/, "");
const apiKey = process.env.ZYPHOR_API_KEY;
const inputPath = process.argv[2];
const chunkSize = 3 * 1024 * 1024;

if (!apiKey || !inputPath) {
  throw new Error("Usage: ZYPHOR_API_KEY=zyp_live_... node examples/node-api-upload.mjs <file-path>");
}

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(options.body instanceof Uint8Array ? { "Content-Type": "application/octet-stream" } : { "Content-Type": "application/json" }),
      ...options.headers,
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Zyphor API request failed (${response.status}).`);
  return payload;
}

const plaintext = await readFile(inputPath);
if (plaintext.byteLength === 0 || plaintext.byteLength > 50 * 1024 * 1024) {
  throw new Error("Choose a file between 1 byte and 50 MiB.");
}

// Encrypt locally before any file bytes are sent to Zyphor.
const password = randomBytes(32).toString("base64url");
const salt = randomBytes(16);
const iv = randomBytes(12);
const keyMaterial = await webcrypto.subtle.importKey(
  "raw",
  new TextEncoder().encode(password),
  "PBKDF2",
  false,
  ["deriveKey"],
);
const fileKey = await webcrypto.subtle.deriveKey(
  { name: "PBKDF2", salt, iterations: 100_000, hash: "SHA-512" },
  keyMaterial,
  { name: "AES-GCM", length: 256 },
  false,
  ["encrypt"],
);
const ciphertext = new Uint8Array(await webcrypto.subtle.encrypt({ name: "AES-GCM", iv }, fileKey, plaintext));

const transfer = await request("/api/v1/transfers", {
  method: "POST",
  body: JSON.stringify({
    expiresInHours: 168,
    maxDownloads: 0,
    allowSave: false,
    authRequired: false,
    burnAfterDownload: false,
    files: [{
      name: basename(inputPath),
      size: ciphertext.byteLength,
      mimeType: "application/octet-stream",
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
    }],
  }),
});

const file = transfer.files[0];
for (let chunkIndex = 0, offset = 0; offset < ciphertext.byteLength; chunkIndex += 1, offset += chunkSize) {
  const chunk = ciphertext.subarray(offset, Math.min(offset + chunkSize, ciphertext.byteLength));
  await request(`/api/v1/transfers/${transfer.transferId}/files/${file.id}/chunks/${chunkIndex}`, {
    method: "PUT",
    body: chunk,
  });
}

await request(`/api/v1/transfers/${transfer.transferId}/files/${file.id}/complete`, { method: "POST" });
const completed = await request(`/api/v1/transfers/${transfer.transferId}/complete`, { method: "POST" });
process.stdout.write(`${completed.shareUrl}#${password}\n`);
