import { createHmac } from "node:crypto";
import { DEFAULT_STUN_URL, type WebRtcIceConfiguration } from "./webrtc-ice-shared";

export { DEFAULT_STUN_URL } from "./webrtc-ice-shared";
const TURN_CREDENTIAL_TTL_SECONDS = 30 * 60;
const CLOUDFLARE_TURN_CREDENTIAL_TTL_SECONDS = 30 * 60;

type CloudflareTurnIceServer = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createWebRtcIceConfiguration(
  channelId: string,
  turnUrls: string | undefined,
  sharedSecret: string | undefined,
  nowMilliseconds = Date.now(),
): WebRtcIceConfiguration {
  const iceServers: RTCIceServer[] = [{ urls: DEFAULT_STUN_URL }];
  const rawUrls = turnUrls?.trim();
  const secret = sharedSecret?.trim();

  if (!rawUrls || !secret) return { iceServers, relayConfigured: false };

  const urls = [...new Set(rawUrls.split(",").map((url) => url.trim()).filter(Boolean))];
  if (
    urls.length === 0 ||
    urls.length > 8 ||
    urls.some((url) => url.length > 512 || /\s/.test(url) || !/^turns?:/i.test(url))
  ) {
    throw new Error("TURN_URLS must contain up to eight comma-separated turn: or turns: URLs.");
  }

  const credentialExpiresAt = Math.floor(nowMilliseconds / 1000) + TURN_CREDENTIAL_TTL_SECONDS;
  const username = `${credentialExpiresAt}:${channelId}`;
  const credential = createHmac("sha1", secret).update(username).digest("base64");

  iceServers.push({ urls, username, credential });
  return { iceServers, relayConfigured: true, credentialExpiresAt };
}

/** Fetches short-lived ICE credentials from Cloudflare without exposing the TURN key to browsers. */
export async function createCloudflareWebRtcIceConfiguration(
  keyId: string | undefined,
  keyApiToken: string | undefined,
  nowMilliseconds = Date.now(),
): Promise<WebRtcIceConfiguration> {
  const iceServers: RTCIceServer[] = [{ urls: DEFAULT_STUN_URL }];
  const id = keyId?.trim();
  const apiToken = keyApiToken?.trim();

  if (!id || !apiToken) return { iceServers, relayConfigured: false };
  if (!/^[a-f0-9]{32}$/i.test(id) || !/^[a-f0-9]{64}$/i.test(apiToken)) {
    throw new Error("Cloudflare TURN key credentials have an invalid format.");
  }

  const response = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ttl: CLOUDFLARE_TURN_CREDENTIAL_TTL_SECONDS }),
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    },
  );

  if (!response.ok) throw new Error(`Cloudflare TURN credential service returned ${response.status}.`);

  const payload: unknown = await response.json().catch(() => null);
  if (!isRecord(payload) || !Array.isArray(payload.iceServers)) {
    throw new Error("Cloudflare TURN credential service returned an invalid response.");
  }

  let hasTurnServer = false;
  for (const candidate of payload.iceServers as unknown[]) {
    if (!isRecord(candidate)) throw new Error("Cloudflare TURN returned an invalid ICE server.");
    const server = candidate as CloudflareTurnIceServer;
    const urls = (Array.isArray(server.urls) ? server.urls : [server.urls])
      .filter((url): url is string => typeof url === "string");
    if (
      urls.length === 0 ||
      urls.length > 8 ||
      urls.some((url) => url.length > 512 || /\s/.test(url) || !/^(stun|stuns|turn|turns):/i.test(url))
    ) {
      throw new Error("Cloudflare TURN returned invalid ICE server URLs.");
    }

    const containsTurn = urls.some((url) => /^turns?:/i.test(url));
    if (containsTurn) {
      if (
        typeof server.username !== "string" ||
        server.username.length === 0 ||
        server.username.length > 1024 ||
        typeof server.credential !== "string" ||
        server.credential.length === 0 ||
        server.credential.length > 1024
      ) {
        throw new Error("Cloudflare TURN returned invalid short-lived credentials.");
      }
      hasTurnServer = true;
      iceServers.push({ urls, username: server.username, credential: server.credential });
    } else {
      iceServers.push({ urls });
    }
  }

  if (!hasTurnServer) throw new Error("Cloudflare TURN did not return a relay server.");

  return {
    iceServers,
    relayConfigured: true,
    credentialExpiresAt: Math.floor(nowMilliseconds / 1000) + CLOUDFLARE_TURN_CREDENTIAL_TTL_SECONDS,
  };
}
