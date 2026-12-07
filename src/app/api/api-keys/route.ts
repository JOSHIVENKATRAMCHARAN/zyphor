import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "@/lib/csrf-shared";
import { getClientIp, isSameOrigin, isValidUuid, noStoreJson } from "@/lib/security";

export const runtime = "nodejs";

const ALLOWED_SCOPES = new Set(["transfers:read", "transfers:write", "transfers:delete"]);
const MAX_ACTIVE_KEYS = 10;

function hasCsrfToken(request: NextRequest): boolean {
  const cookie = request.cookies.get(CSRF_COOKIE_NAME)?.value;
  const header = request.headers.get(CSRF_HEADER_NAME);
  return Boolean(cookie && header && cookie === header);
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });

    const keys = await prisma.apiKey.findMany({
      where: { user_id: user.id },
      orderBy: { created_at: "desc" },
      select: { id: true, name: true, key_prefix: true, scopes: true, created_at: true, last_used_at: true, expires_at: true, revoked_at: true },
    });
    return noStoreJson({ apiKeys: keys });
  } catch (error) {
    console.error("API key list failed:", error);
    return noStoreJson({ error: "Unable to load API keys." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid request origin." }, { status: 403 });
    if (!hasCsrfToken(request)) return noStoreJson({ error: "CSRF validation failed." }, { status: 403 });

    const user = await getUser();
    if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });

    const allowed = await checkRateLimit(`${getClientIp(request)}:${user.id}`, "create_api_key", 10, 60);
    if (!allowed) return noStoreJson({ error: "Too many API key changes. Try again later." }, { status: 429 });

    const body = await request.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim().slice(0, 64) : "";
    const scopeCandidates: unknown[] = Array.isArray(body?.scopes) ? body.scopes : [];
    if (scopeCandidates.some((scope) => typeof scope !== "string" || !ALLOWED_SCOPES.has(scope))) {
      return noStoreJson({ error: "Choose at least one valid permission." }, { status: 400 });
    }
    const scopes = [...new Set(scopeCandidates as string[])];
    const expiryDays = body?.expiresInDays;
    if (!name || scopes.length === 0) {
      return noStoreJson({ error: "Add a name and choose at least one valid permission." }, { status: 400 });
    }
    if (![30, 90, 180, 365, 0].includes(expiryDays)) {
      return noStoreJson({ error: "Choose an expiry of 30, 90, 180, 365 days, or never." }, { status: 400 });
    }

    const token = `zyp_live_${crypto.randomBytes(32).toString("base64url")}`;
    const expiresAt = expiryDays === 0 ? null : new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000);
    const record = await prisma.$transaction(async (tx) => {
      const lockKey = `api-key-count:${user.id}`;
      await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_advisory_xact_lock(hashtext(${lockKey})::bigint) IS NULL AS locked
      `;
      const now = new Date();
      const activeCount = await tx.apiKey.count({
        where: {
          user_id: user.id,
          revoked_at: null,
          OR: [{ expires_at: null }, { expires_at: { gt: now } }],
        },
      });
      if (activeCount >= MAX_ACTIVE_KEYS) throw new Error("API_KEY_LIMIT");

      return tx.apiKey.create({
        data: {
          user_id: user.id,
          name,
          key_prefix: token.slice(0, 16),
          key_hash: crypto.createHash("sha256").update(token).digest("hex"),
          scopes,
          expires_at: expiresAt,
        },
        select: { id: true, name: true, key_prefix: true, scopes: true, created_at: true, expires_at: true },
      });
    }, { maxWait: 5_000, timeout: 5_000 });

    return noStoreJson({ apiKey: record, secret: token }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "API_KEY_LIMIT") {
      return noStoreJson({ error: `You can have at most ${MAX_ACTIVE_KEYS} active API keys.` }, { status: 409 });
    }
    console.error("API key creation failed:", error);
    return noStoreJson({ error: "Unable to create an API key." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid request origin." }, { status: 403 });
    if (!hasCsrfToken(request)) return noStoreJson({ error: "CSRF validation failed." }, { status: 403 });

    const user = await getUser();
    if (!user) return noStoreJson({ error: "Unauthorized" }, { status: 401 });
    const allowed = await checkRateLimit(`${getClientIp(request)}:${user.id}`, "revoke_api_key", 30, 60);
    if (!allowed) return noStoreJson({ error: "Too many API key changes. Try again later." }, { status: 429 });
    const id = new URL(request.url).searchParams.get("id") || "";
    if (!isValidUuid(id)) return noStoreJson({ error: "Invalid API key id." }, { status: 400 });

    const result = await prisma.apiKey.updateMany({
      where: { id, user_id: user.id, revoked_at: null },
      data: { revoked_at: new Date() },
    });
    if (result.count === 0) return noStoreJson({ error: "API key not found." }, { status: 404 });
    return noStoreJson({ success: true });
  } catch (error) {
    console.error("API key revocation failed:", error);
    return noStoreJson({ error: "Unable to revoke the API key." }, { status: 503 });
  }
}
