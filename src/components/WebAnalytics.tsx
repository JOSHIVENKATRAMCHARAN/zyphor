"use client";

import { usePathname } from "next/navigation";
import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

const PUBLIC_SINGLE_SEGMENT_ROUTES = new Set([
  "/chat",
  "/dashboard",
  "/license",
  "/login",
  "/policy",
  "/profile",
  "/register",
  "/terms",
]);

function isTrackablePath(path: string): boolean {
  const pathname = path.replace(/\/+$/, "") || "/";
  const segments = pathname.split("/").filter(Boolean);
  const isUnlistedSingleSegmentRoute =
    segments.length === 1 && !PUBLIC_SINGLE_SEGMENT_ROUTES.has(pathname);
  const isPrivateIdRoute =
    /^\/(?:p2p|chat\/call|dashboard\/(?:notes|tasks))\/[^/]+$/.test(pathname);

  return !isUnlistedSingleSegmentRoute && !isPrivateIdRoute;
}

function sanitizeAnalyticsEvent(event: BeforeSendEvent): BeforeSendEvent | null {
  let url: URL;

  try {
    url = new URL(event.url, window.location.origin);
  } catch {
    return null;
  }

  if (!isTrackablePath(url.pathname)) return null;

  // Query strings and fragments can contain OAuth values or embedded encryption keys.
  url.search = "";
  url.hash = "";

  return { ...event, url: url.toString() };
}

export default function WebAnalytics() {
  const pathname = usePathname();

  if (!pathname || !isTrackablePath(pathname)) return null;

  return <Analytics beforeSend={sanitizeAnalyticsEvent} />;
}
