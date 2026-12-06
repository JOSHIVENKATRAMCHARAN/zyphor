import { withCsrfHeaders } from "@/lib/csrf-client";
import { DEFAULT_STUN_URL, type WebRtcIceConfiguration } from "@/lib/webrtc-ice-shared";

export const DEFAULT_WEBRTC_ICE_SERVERS: RTCIceServer[] = [{ urls: DEFAULT_STUN_URL }];

export async function fetchWebRtcIceConfiguration(channelId: string): Promise<WebRtcIceConfiguration> {
  const response = await fetch("/api/webrtc/ice-config", {
    method: "POST",
    headers: withCsrfHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ channelId }),
  });

  const result = await response.json().catch(() => null) as WebRtcIceConfiguration | { error?: string } | null;
  if (!response.ok || !result || !("iceServers" in result) || !Array.isArray(result.iceServers)) {
    const error = result && "error" in result ? result.error : undefined;
    throw new Error(error || "Unable to load WebRTC relay settings.");
  }

  return result;
}
