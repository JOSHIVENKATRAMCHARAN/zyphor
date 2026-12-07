import { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "@/lib/csrf-shared";
import { createCloudflareWebRtcIceConfiguration, createWebRtcIceConfiguration } from "@/lib/webrtc-turn";
import { getClientIp, isSameOrigin, isValidChannelId, noStoreJson } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return noStoreJson({ error: "Invalid request origin" }, { status: 403 });

  const csrfCookie = request.cookies.get(CSRF_COOKIE_NAME)?.value;
  const csrfHeader = request.headers.get(CSRF_HEADER_NAME);
  if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
    return noStoreJson({ error: "CSRF validation failed" }, { status: 403 });
  }

  let body: { channelId?: unknown };
  try {
    body = await request.json();
  } catch {
    return noStoreJson({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body.channelId !== "string" || !isValidChannelId(body.channelId)) {
    return noStoreJson({ error: "Invalid channel id" }, { status: 400 });
  }

  const ip = getClientIp(request);
  const allowed = await checkRateLimit(ip, "webrtc_ice_config", 30, 60);
  if (!allowed) return noStoreJson({ error: "Rate limit exceeded" }, { status: 429 });

  try {
    const provider = process.env.TURN_PROVIDER?.trim().toLowerCase();
    if (provider && provider !== "cloudflare" && provider !== "coturn") {
      throw new Error("TURN_PROVIDER must be 'cloudflare' or 'coturn'.");
    }
    const configuration = provider === "cloudflare"
      ? await createCloudflareWebRtcIceConfiguration(process.env.TURN_KEY_ID, process.env.TURN_KEY_API_TOKEN)
      : createWebRtcIceConfiguration(
        body.channelId,
        process.env.TURN_URLS,
        process.env.TURN_SHARED_SECRET,
      );
    return noStoreJson(configuration);
  } catch (error) {
    console.error("Invalid WebRTC TURN configuration:", error);
    return noStoreJson({ error: "The WebRTC relay configuration is invalid." }, { status: 503 });
  }
}
