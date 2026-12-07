"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, HardDrive } from "lucide-react";

type StorageUsage = {
  account: { files: number; bytes: number };
  workspace: { files: number; usedBytes: number; quotaBytes: number; usedPercent: number; warning: boolean; exceeded: boolean };
  database: { usedBytes: number; quotaBytes: number; usedPercent: number; warning: boolean; exceeded: boolean };
};

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let amount = value / 1024;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  return `${amount.toFixed(amount >= 10 ? 0 : 1)} ${units[unit]}`;
}

function Meter({ label, usedBytes, quotaBytes, usedPercent, warning, exceeded }: {
  label: string;
  usedBytes: number;
  quotaBytes: number;
  usedPercent: number;
  warning: boolean;
  exceeded: boolean;
}) {
  const fill = exceeded ? "#ef4444" : warning ? "#f59e0b" : "#38bdf8";

  return (
    <div style={{ marginTop: "0.75rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", color: "var(--text-secondary)", fontSize: "0.9rem" }}>
        <span>{label}</span>
        <span>{formatBytes(usedBytes)} / {formatBytes(quotaBytes)} ({usedPercent}%)</span>
      </div>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={usedPercent} style={{ height: "8px", marginTop: "0.45rem", borderRadius: "999px", background: "rgba(255,255,255,0.1)", overflow: "hidden" }}>
        <div style={{ width: `${usedPercent}%`, height: "100%", background: fill, transition: "width 180ms ease" }} />
      </div>
    </div>
  );
}

export default function StorageUsageCard() {
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    void fetch("/api/storage/usage", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error || "Storage usage is unavailable.");
        setUsage(payload);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof Error ? reason.message : "Storage usage is unavailable.");
      });

    return () => controller.abort();
  }, []);

  if (error) {
    return <p role="status" style={{ color: "var(--text-secondary)", margin: "0 0 1.5rem" }}>{error}</p>;
  }
  if (!usage) {
    return <p role="status" style={{ color: "var(--text-secondary)", margin: "0 0 1.5rem" }}>Loading storage usage…</p>;
  }

  const warning = usage.workspace.warning || usage.database.warning;
  const exceeded = usage.workspace.exceeded || usage.database.exceeded;

  return (
    <section className="glass-panel" aria-label="Storage usage" style={{ padding: "1.25rem", borderRadius: "var(--radius-lg)", marginBottom: "2rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontWeight: 700 }}>
        <HardDrive size={19} aria-hidden="true" />
        <span>Storage usage</span>
      </div>
      <p style={{ margin: "0.5rem 0 0", color: "var(--text-secondary)", fontSize: "0.9rem" }}>
        Your active transfers use {formatBytes(usage.account.bytes)} across {usage.account.files} file{usage.account.files === 1 ? "" : "s"}.
      </p>
      <Meter label="Shared file-storage limit" {...usage.workspace} />
      <Meter label="Database storage" {...usage.database} />
      {(warning || exceeded) && (
        <p role="status" aria-live="polite" style={{ display: "flex", alignItems: "center", gap: "0.5rem", margin: "1rem 0 0", color: exceeded ? "#fca5a5" : "#fcd34d" }}>
          <AlertTriangle size={17} aria-hidden="true" />
          {exceeded
            ? "The storage limit has been reached. Remove old transfers before uploading more files."
            : "Storage is above 80% of its configured limit. Remove unneeded transfers to free space."}
        </p>
      )}
    </section>
  );
}
