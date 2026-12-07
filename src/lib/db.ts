import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

function getSafeTarget(value: string): string {
  try {
    const url = new URL(value);
    return `${url.host}${url.pathname}`;
  } catch {
    return "invalid-url";
  }
}

function getConnectionString(): string {
  const value = process.env.DATABASE_URL?.trim() || "";

  if (!value) {
    throw new Error("DATABASE_URL is not set.");
  }

  if (value.includes("your-prisma-postgres-host") || value.includes("db.your-project-ref.supabase.co")) {
    throw new Error("DATABASE_URL is still a placeholder. Set it to the Prisma Postgres connection string from your Vercel project.");
  }

  return value;
}

function shouldDisableTlsVerification(connectionString: string): boolean {
  const explicitSetting = process.env.DATABASE_SSL_NO_VERIFY?.trim().toLowerCase();
  if (explicitSetting === "true") return true;
  if (explicitSetting === "false") return false;

  try {
    const sslMode = new URL(connectionString).searchParams.get("sslmode")?.toLowerCase();
    return sslMode === "no-verify";
  } catch {
    return false;
  }
}

function normalizeConnectionStringForPg(
  connectionString: string,
  disableTlsVerification: boolean
): string {
  try {
    const url = new URL(connectionString);

    // When ssl config is passed explicitly to pg, keep SSL query params out of URL
    // to avoid pg overriding config values from connection string.
    url.searchParams.delete("sslmode");
    url.searchParams.delete("sslrootcert");
    url.searchParams.delete("sslcert");
    url.searchParams.delete("sslkey");

    if (!disableTlsVerification) {
      url.searchParams.set("sslmode", "require");
    }

    return url.toString();
  } catch {
    return connectionString;
  }
}

function createPrismaClient() {
  const connectionString = getConnectionString();
  const disableTlsVerification = shouldDisableTlsVerification(connectionString);
  const requestedPoolMax = Number.parseInt(process.env.PG_POOL_MAX || "3", 10);
  const poolMax = Number.isSafeInteger(requestedPoolMax) && requestedPoolMax >= 1 && requestedPoolMax <= 20
    ? requestedPoolMax
    : 3;
  const normalizedConnectionString = normalizeConnectionStringForPg(
    connectionString,
    disableTlsVerification
  );

  const adapter = new PrismaPg({
    connectionString: normalizedConnectionString,
    max: poolMax,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    ...(disableTlsVerification ? { ssl: { rejectUnauthorized: false } } : {}),
  });

  if (disableTlsVerification) {
    console.warn("[db] TLS certificate verification is disabled for Prisma (DATABASE_SSL_NO_VERIFY=true or sslmode=no-verify).");
  }

  if (process.env.PRISMA_LOG_QUERIES === "true") {
    return new PrismaClient({ adapter, log: ["query", "error", "warn"] });
  }
  return new PrismaClient({ adapter });
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaHostLogged: boolean | undefined;
};

let cachedPrisma: PrismaClient | undefined = globalForPrisma.prisma;

export function getPrismaClient(): PrismaClient {
  if (cachedPrisma) {
    return cachedPrisma;
  }
  if (globalForPrisma.prisma) {
    cachedPrisma = globalForPrisma.prisma;
    return cachedPrisma;
  }

  cachedPrisma = createPrismaClient();
  globalForPrisma.prisma = cachedPrisma;

  if (process.env.NODE_ENV !== "production" && !globalForPrisma.prismaHostLogged) {
    console.warn(`[db] Active Prisma target=${getSafeTarget(process.env.DATABASE_URL || "")}`);
    globalForPrisma.prismaHostLogged = true;
  }

  return cachedPrisma;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    if (prop === "then" || prop === "$$typeof") {
      return undefined;
    }
    const client = getPrismaClient();
    const value = Reflect.get(client, prop, receiver);
    if (typeof value === "function") {
      return value.bind(client);
    }
    return value;
  },
});

