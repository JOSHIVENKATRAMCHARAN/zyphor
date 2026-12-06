export type DownloadPolicyLink = {
  expires_at: Date;
  max_downloads: number;
  current_downloads: number;
  auth_required: number;
  burn_after_download: boolean;
  lifecycle_status: string;
};

export type DownloadDenial = "LINK_EXPIRED" | "AUTH_REQUIRED" | "LIMIT_REACHED";

export function getDownloadDenial(
  link: DownloadPolicyLink,
  authenticated: boolean,
  now = new Date(),
): DownloadDenial | null {
  if (link.lifecycle_status !== "ACTIVE" || link.expires_at <= now) return "LINK_EXPIRED";
  if (link.auth_required === 1 && !authenticated) return "AUTH_REQUIRED";
  if (link.burn_after_download && link.current_downloads > 0) return "LIMIT_REACHED";
  if (link.max_downloads > 0 && link.current_downloads >= link.max_downloads) return "LIMIT_REACHED";
  return null;
}

export function isDownloadLimitReached(maxDownloads: number, completed: number, activeReservations: number): boolean {
  return maxDownloads > 0 && completed + activeReservations >= maxDownloads;
}
