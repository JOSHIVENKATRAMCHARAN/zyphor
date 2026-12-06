import assert from "node:assert/strict";
import test from "node:test";
import { getDownloadDenial, isDownloadLimitReached, type DownloadPolicyLink } from "../download-policy";

const baseline: DownloadPolicyLink = {
  expires_at: new Date("2027-01-01T00:00:00Z"),
  max_downloads: 1,
  current_downloads: 0,
  auth_required: 0,
  burn_after_download: false,
  lifecycle_status: "ACTIVE",
};

const now = new Date("2026-12-06T00:00:00Z");

test("download policy allows an active, unexpired share within its limit", () => {
  assert.equal(getDownloadDenial(baseline, false, now), null);
});

test("download policy denies expired or non-active shares", () => {
  assert.equal(getDownloadDenial({ ...baseline, expires_at: now }, false, now), "LINK_EXPIRED");
  assert.equal(getDownloadDenial({ ...baseline, lifecycle_status: "BURNED" }, false, now), "LINK_EXPIRED");
});

test("download policy requires authentication and enforces burn and total limits", () => {
  assert.equal(getDownloadDenial({ ...baseline, auth_required: 1 }, false, now), "AUTH_REQUIRED");
  assert.equal(getDownloadDenial({ ...baseline, max_downloads: 1, current_downloads: 1 }, true, now), "LIMIT_REACHED");
  assert.equal(getDownloadDenial({ ...baseline, burn_after_download: true, current_downloads: 1 }, true, now), "LIMIT_REACHED");
});

test("download policy reserves the final download and treats zero as unlimited", () => {
  assert.equal(isDownloadLimitReached(1, 0, 1), true);
  assert.equal(isDownloadLimitReached(2, 1, 0), false);
  assert.equal(isDownloadLimitReached(0, 2000, 10), false);
});
