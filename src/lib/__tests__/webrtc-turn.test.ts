import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { createWebRtcIceConfiguration, DEFAULT_STUN_URL } from "../webrtc-turn";

test("WebRTC uses STUN only when no TURN relay is configured", () => {
  const config = createWebRtcIceConfiguration("a1b2c3d4", undefined, undefined, 1_800_000_000_000);

  assert.equal(config.relayConfigured, false);
  assert.deepEqual(config.iceServers, [{ urls: DEFAULT_STUN_URL }]);
});

test("WebRTC issues expiring Coturn REST credentials without returning the shared secret", () => {
  const config = createWebRtcIceConfiguration(
    "a1b2c3d4",
    "turn:relay.example.com:3478?transport=udp, turns:relay.example.com:5349?transport=tcp",
    "server-shared-secret",
    1_800_000_000_000,
  );
  const expiresAt = Math.floor(1_800_000_000_000 / 1000) + 30 * 60;
  const username = `${expiresAt}:a1b2c3d4`;
  const expectedCredential = createHmac("sha1", "server-shared-secret").update(username).digest("base64");

  assert.equal(config.relayConfigured, true);
  assert.equal(config.credentialExpiresAt, expiresAt);
  assert.deepEqual(config.iceServers[1], {
    urls: ["turn:relay.example.com:3478?transport=udp", "turns:relay.example.com:5349?transport=tcp"],
    username,
    credential: expectedCredential,
  });
  assert.equal(JSON.stringify(config).includes("server-shared-secret"), false);
});

test("WebRTC rejects invalid or excessive TURN URLs", () => {
  assert.throws(() => createWebRtcIceConfiguration("a1b2c3d4", "https://relay.example.com", "secret"));
  const excessiveUrls = Array.from({ length: 9 }, (_, index) => `turn:relay${index}.example.com`).join(",");
  assert.throws(() => createWebRtcIceConfiguration("a1b2c3d4", excessiveUrls, "secret"));
});
