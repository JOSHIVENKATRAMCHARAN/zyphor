import Link from "next/link";
import ApiStatusPanel from "./ApiStatusPanel";

export const metadata = {
  title: "API Status | Zyphor",
  description: "Live health of the Zyphor API, Prisma Postgres, and encrypted file storage.",
};

export default function ApiStatusPage() {
  return (
    <main style={{ minHeight: "100vh", maxWidth: 900, margin: "0 auto", padding: "clamp(1rem, 4vw, 3rem)", color: "var(--text-primary)" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", marginBottom: "2rem" }}>
        <div>
          <Link href="/docs/api" style={{ color: "var(--text-secondary)", textDecoration: "none" }}>← API guide</Link>
          <h1 className="title-gradient" style={{ fontSize: "clamp(2rem, 5vw, 3rem)", margin: ".75rem 0 .25rem" }}>Zyphor API status</h1>
          <p style={{ color: "var(--text-secondary)" }}>Live service checks from the current Zyphor deployment.</p>
        </div>
        <Link href="/docs/api/swagger" className="btn btn-primary">Open Swagger UI</Link>
      </header>
      <ApiStatusPanel />
    </main>
  );
}
