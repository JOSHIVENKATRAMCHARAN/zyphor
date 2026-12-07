"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, CheckCircle2, CircleAlert, LoaderCircle, RefreshCw } from "lucide-react";

type ServiceState = "ok" | "unavailable" | "checking" | "unknown";
type HealthResponse = {
  status: string;
  timestamp?: string;
  latencyMs?: number;
  checks?: { api?: ServiceState; database?: ServiceState; fileStorage?: ServiceState };
  storageProvider?: string;
};

function StateIcon({ state }: { state: ServiceState }) {
  if (state === "ok") return <CheckCircle2 size={19} color="#34d399" aria-hidden="true" />;
  if (state === "unavailable") return <CircleAlert size={19} color="#fb7185" aria-hidden="true" />;
  if (state === "checking") return <LoaderCircle size={19} color="#93c5fd" className="status-spin" aria-hidden="true" />;
  return <Activity size={19} color="#fbbf24" aria-hidden="true" />;
}

function stateLabel(state: ServiceState) {
  if (state === "ok") return "Operational";
  if (state === "unavailable") return "Unavailable";
  if (state === "checking") return "Checking";
  return "Unknown";
}

export default function ApiStatusPanel() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [apiState, setApiState] = useState<ServiceState>("checking");
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [manualRefresh, setManualRefresh] = useState(0);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const startedAt = performance.now();
    try {
      const response = await fetch("/api/health", { cache: "no-store", signal });
      const payload = await response.json() as HealthResponse;
      if (signal?.aborted) return;
      setHealth({ ...payload, latencyMs: payload.latencyMs ?? Math.round(performance.now() - startedAt) });
      setApiState(response.ok ? "ok" : "unavailable");
    } catch {
      if (signal?.aborted) return;
      setHealth(null);
      setApiState("unavailable");
    }
    setLastChecked(new Date());
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const interval = window.setInterval(() => void refresh(), 30_000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [refresh, manualRefresh]);

  const checks: Array<{ name: string; state: ServiceState; detail: string }> = [
    { name: "Public API", state: apiState, detail: "Health endpoint and application responses" },
    { name: "Prisma Postgres", state: health?.checks?.database ?? (apiState === "unavailable" ? "unavailable" : "checking"), detail: "Database connectivity" },
    { name: "Encrypted file storage", state: health?.checks?.fileStorage ?? (apiState === "unavailable" ? "unavailable" : "checking"), detail: health?.storageProvider ?? "Postgres chunk table" },
  ];
  const overallState = apiState === "unavailable" || checks.some((check) => check.state === "unavailable")
    ? "unavailable"
    : checks.every((check) => check.state === "ok") ? "ok" : "checking";

  return (
    <section>
      <div className="glass-panel" style={{ padding: "clamp(1.25rem, 4vw, 2rem)", marginBottom: "1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap" }}>
          <div>
            <p style={{ color: "var(--text-secondary)", marginBottom: ".5rem" }}>Current system status</p>
            <h2 style={{ display: "flex", alignItems: "center", gap: ".65rem", fontSize: "1.6rem" }}>
              <StateIcon state={overallState} />
              {overallState === "ok" ? "All systems operational" : overallState === "unavailable" ? "Service interruption" : "Checking services"}
            </h2>
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => setManualRefresh((value) => value + 1)}>
            <RefreshCw size={16} /> Refresh now
          </button>
        </div>
        <p style={{ marginTop: "1rem", color: "var(--text-secondary)" }} aria-live="polite">
          {lastChecked ? `Last checked ${lastChecked.toLocaleTimeString()}` : "Checking live service status…"}
          {health?.latencyMs !== undefined && ` · ${health.latencyMs} ms`}
          {health?.timestamp && ` · Server time ${new Date(health.timestamp).toLocaleTimeString()}`}
        </p>
      </div>

      <div className="glass-panel" style={{ padding: ".5rem 1.5rem" }}>
        {checks.map((check) => (
          <div key={check.name} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", padding: "1.1rem 0", borderBottom: check.name === "Encrypted file storage" ? 0 : "1px solid var(--glass-border)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: ".8rem" }}>
              <StateIcon state={check.state} />
              <div>
                <h3 style={{ fontSize: "1rem", marginBottom: ".2rem" }}>{check.name}</h3>
                <p style={{ color: "var(--text-secondary)", fontSize: ".9rem" }}>{check.detail}</p>
              </div>
            </div>
            <span style={{ color: check.state === "ok" ? "#34d399" : check.state === "unavailable" ? "#fb7185" : "#fbbf24", whiteSpace: "nowrap" }}>{stateLabel(check.state)}</span>
          </div>
        ))}
      </div>
      <p style={{ color: "var(--text-secondary)", fontSize: ".85rem", marginTop: "1rem" }}>Status refreshes every 30 seconds. The file storage check verifies that the encrypted chunk table is available.</p>
    </section>
  );
}
