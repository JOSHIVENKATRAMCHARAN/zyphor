"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[dashboard] render failed", { digest: error.digest });
  }, [error]);

  return (
    <main style={{ minHeight: "70vh", display: "grid", placeItems: "center", padding: "2rem" }}>
      <section className="glass-panel" style={{ width: "100%", maxWidth: "600px", padding: "2rem", borderRadius: "var(--radius-lg)" }}>
        <h1 style={{ display: "flex", alignItems: "center", gap: "0.65rem", fontSize: "1.5rem" }}><AlertTriangle color="#f59e0b" /> Dashboard could not load</h1>
        <p style={{ color: "var(--text-secondary)" }}>Your dashboard data is temporarily unavailable. Try again, or return to the home page.</p>
        {error.digest && <p style={{ color: "var(--text-secondary)", fontSize: "0.85rem" }}>Diagnostic ID: <code>{error.digest}</code></p>}
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          <button onClick={reset} className="btn btn-primary">Try again</button>
          <Link href="/" className="btn btn-secondary">Go home</Link>
        </div>
      </section>
    </main>
  );
}
