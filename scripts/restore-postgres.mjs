import { spawn } from "node:child_process";
import { createDecipheriv } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("ZYPHORA1", "ascii");
const HEADER_BYTES = MAGIC.length + 12;
const TAG_BYTES = 16;

function getEncryptionKey() {
  const value = process.env.BACKUP_ENCRYPTION_KEY || "";
  if (!/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error("BACKUP_ENCRYPTION_KEY must be a 64-character hex AES-256 key.");
  }
  return Buffer.from(value, "hex");
}

function parseDatabaseUrl(value) {
  const url = new URL(value);
  const password = decodeURIComponent(url.password);
  url.password = "";
  for (const key of ["schema", "connection_limit", "pool_timeout", "pgbouncer", "sslaccept"]) {
    url.searchParams.delete(key);
  }
  return { connectionString: url.toString(), password, databaseName: decodeURIComponent(url.pathname.slice(1)) };
}

function waitForSuccessfulExit(child) {
  return new Promise((resolvePromise, rejectPromise) => {
    child.once("error", rejectPromise);
    child.once("close", (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`pg_restore exited with status ${code ?? "unknown"}.`));
    });
  });
}

const backupPath = process.argv[2];
if (!backupPath) throw new Error("Pass the encrypted backup file path as the first argument.");
if (process.env.RESTORE_CONFIRMATION !== "restore-to-scratch") {
  throw new Error("Set RESTORE_CONFIRMATION=restore-to-scratch to confirm an isolated restore.");
}

const sourceValue = process.env.DATABASE_URL;
const targetValue = process.env.RESTORE_TARGET_DATABASE_URL;
if (!sourceValue || !targetValue) throw new Error("Set DATABASE_URL and RESTORE_TARGET_DATABASE_URL.");
const source = parseDatabaseUrl(sourceValue);
const target = parseDatabaseUrl(targetValue);
if (
  source.connectionString === target.connectionString ||
  (new URL(source.connectionString).host === new URL(target.connectionString).host && source.databaseName === target.databaseName)
) {
  throw new Error("Refusing to restore into the source database.");
}
if (!/(scratch|restore)/i.test(target.databaseName)) {
  throw new Error("Restore target database name must include 'scratch' or 'restore'.");
}

const key = getEncryptionKey();
const backupInfo = await stat(backupPath);
if (backupInfo.size <= HEADER_BYTES + TAG_BYTES) throw new Error("Backup file is empty or truncated.");

const backup = await open(backupPath, "r");
const header = Buffer.alloc(HEADER_BYTES);
const tag = Buffer.alloc(TAG_BYTES);
try {
  await backup.read(header, 0, HEADER_BYTES, 0);
  await backup.read(tag, 0, TAG_BYTES, backupInfo.size - TAG_BYTES);
} finally {
  await backup.close();
}
if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Backup file signature is invalid.");

const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(MAGIC.length));
decipher.setAuthTag(tag);
const restore = spawn(process.env.PG_RESTORE_PATH || "pg_restore", [
  "--format=custom",
  "--no-owner",
  "--no-acl",
  "--exit-on-error",
  "--dbname",
  target.connectionString,
  "-",
], {
  stdio: ["pipe", "inherit", "inherit"],
  env: { ...process.env, ...(target.password ? { PGPASSWORD: target.password } : {}) },
});

await Promise.all([
  pipeline(
    createReadStream(backupPath, { start: HEADER_BYTES, end: backupInfo.size - TAG_BYTES - 1 }),
    decipher,
    restore.stdin,
  ),
  waitForSuccessfulExit(restore),
]);
process.stdout.write(`Encrypted backup restored into scratch database '${target.databaseName}'.\n`);
