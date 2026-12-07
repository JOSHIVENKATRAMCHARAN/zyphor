import { spawn } from "node:child_process";
import { randomBytes, createCipheriv } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("ZYPHORA1", "ascii");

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
  return { connectionString: url.toString(), password };
}

function waitForSuccessfulExit(child, name) {
  return new Promise((resolvePromise, rejectPromise) => {
    child.once("error", rejectPromise);
    child.once("close", (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`${name} exited with status ${code ?? "unknown"}.`));
    });
  });
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is not set.");
const key = getEncryptionKey();
const outputDirectory = process.env.ZYPHOR_BACKUP_DIR;
if (!outputDirectory) throw new Error("Set ZYPHOR_BACKUP_DIR to a private backup directory.");

const { connectionString, password } = parseDatabaseUrl(databaseUrl);
const directory = resolve(outputDirectory);
await mkdir(directory, { recursive: true });
const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const destination = join(directory, `zyphor-${timestamp}.dump.zyp`);
const temporary = `${destination}.partial`;
const iv = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", key, iv);
const child = spawn(process.env.PG_DUMP_PATH || "pg_dump", [
  "--format=custom",
  "--no-owner",
  "--no-acl",
  "--dbname",
  connectionString,
], {
  stdio: ["ignore", "pipe", "inherit"],
  env: { ...process.env, ...(password ? { PGPASSWORD: password } : {}) },
});

let headerWritten = false;
const withHeaderAndTag = new Transform({
  transform(chunk, _encoding, callback) {
    if (!headerWritten) {
      this.push(MAGIC);
      this.push(iv);
      headerWritten = true;
    }
    callback(null, chunk);
  },
  flush(callback) {
    try {
      this.push(cipher.getAuthTag());
      callback();
    } catch (error) {
      callback(error);
    }
  },
});

try {
  await Promise.all([
    pipeline(child.stdout, new Transform({
      transform(chunk, _encoding, callback) {
        try { callback(null, cipher.update(chunk)); }
        catch (error) { callback(error); }
      },
      flush(callback) {
        try { callback(null, cipher.final()); }
        catch (error) { callback(error); }
      },
    }), withHeaderAndTag, createWriteStream(temporary, { flags: "wx" })),
    waitForSuccessfulExit(child, "pg_dump"),
  ]);
  await rename(temporary, destination);
  process.stdout.write(`Encrypted database backup created: ${destination}\n`);
} catch (error) {
  child.kill();
  await rm(temporary, { force: true });
  await rm(destination, { force: true });
  throw error;
}
