import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, noStoreJson } from "@/lib/security";

export type ApiScope = "transfers:read" | "transfers:write" | "transfers:delete";

export type ApiKeyContext = {
  keyId: string;
  userId: string;
  scopes: string[];
};

export type ApiKeyAuthResult =
  | { context: ApiKeyContext; response?: never }
  | { context?: never; response: ReturnType<typeof noStoreJson> };

export async function authenticateApiKey(request: NextRequest, requiredScope: ApiScope): Promise<ApiKeyAuthResult> {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(zyp_live_[A-Za-z0-9_-]{43})$/.exec(header);
  if (!match) {
    return { response: noStoreJson({ error: "A valid Zyphor API key is required." }, { status: 401 }) };
  }

  const keyHash = createHash("sha256").update(match[1]).digest("hex");
  const key = await prisma.apiKey.findUnique({
    where: { key_hash: keyHash },
    select: { id: true, user_id: true, scopes: true, expires_at: true, revoked_at: true, last_used_at: true },
  });
  const now = new Date();
  if (!key || key.revoked_at || (key.expires_at && key.expires_at <= now)) {
    return { response: noStoreJson({ error: "This API key is invalid, expired, or revoked." }, { status: 401 }) };
  }
  if (!key.scopes.includes(requiredScope)) {
    return { response: noStoreJson({ error: `This API key needs the ${requiredScope} permission.` }, { status: 403 }) };
  }

  // Avoid writing to Postgres on every API call while retaining useful last-used data.
  if (!key.last_used_at || now.getTime() - key.last_used_at.getTime() >= 5 * 60_000) {
    await prisma.apiKey.updateMany({
      where: { id: key.id, revoked_at: null },
      data: { last_used_at: now },
    });
  }

  return { context: { keyId: key.id, userId: key.user_id, scopes: key.scopes } };
}

export async function enforceApiRateLimit(
  request: NextRequest,
  context: ApiKeyContext,
  action: string,
  limit: number,
  windowMinutes: number,
) {
  const allowed = await checkRateLimit(
    `${getClientIp(request)}:${context.keyId}`,
    `api_${action}`,
    limit,
    windowMinutes,
  );
  return allowed ? null : noStoreJson({ error: "API rate limit exceeded. Retry later." }, { status: 429 });
}
