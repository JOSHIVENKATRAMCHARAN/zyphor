import { createHmac } from "node:crypto";
import { DEFAULT_STUN_URL, type WebRtcIceConfiguration } from "./webrtc-ice-shared";

export { DEFAULT_STUN_URL } from "./webrtc-ice-shared";
const TURN_CREDENTIAL_TTL_SECONDS = 30 * 60;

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
