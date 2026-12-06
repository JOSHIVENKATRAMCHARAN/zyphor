export const DEFAULT_STUN_URL = "stun:stun.l.google.com:19302";

export type WebRtcIceConfiguration = {
  iceServers: RTCIceServer[];
  relayConfigured: boolean;
  credentialExpiresAt?: number;
};
