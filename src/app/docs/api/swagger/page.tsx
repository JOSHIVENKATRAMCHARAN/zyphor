import Link from "next/link";
import SwaggerExplorer from "./SwaggerExplorer";

export const metadata = {
  title: "Interactive API Explorer | Zyphor",
  description: "Explore and call the Zyphor Transfers API with Swagger UI.",
};

export default function SwaggerApiPage() {
  return (
    <main style={{ minHeight: "100vh", padding: "clamp(1rem, 3vw, 2.5rem)", color: "var(--text-primary)" }}>
      <div style={{ maxWidth: 1280, margin: "0 auto" }}>
        <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", marginBottom: "1.5rem" }}>
          <div>
            <Link href="/docs/api" style={{ color: "var(--text-secondary)", textDecoration: "none" }}>← API guide</Link>
            <h1 className="title-gradient" style={{ fontSize: "clamp(2rem, 5vw, 3rem)", margin: ".75rem 0 .25rem" }}>Interactive API Explorer</h1>
            <p style={{ color: "var(--text-secondary)" }}>Authorize with a Zyphor API key, then try the transfer endpoints.</p>
          </div>
          <Link href="/api-status" className="btn btn-secondary">API status</Link>
        </header>
        <p role="note" style={{ borderLeft: "3px solid #f59e0b", padding: ".75rem 1rem", marginBottom: "1rem", color: "var(--text-secondary)", background: "rgba(245,158,11,.08)" }}>
          API keys are sent to Zyphor when you authorize requests. Use this explorer only on a trusted device; authorization is not persisted after you leave the page. Never put a key in client-side app code.
        </p>
        <SwaggerExplorer />
      </div>
    </main>
  );
}
