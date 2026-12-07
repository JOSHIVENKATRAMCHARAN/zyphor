import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import ApiKeyManager from "./ApiKeyManager";

export const dynamic = "force-dynamic";

export default async function ApiKeysPage() {
  const user = await getUser();
  if (!user) redirect("/login");

  const apiKeys = await prisma.apiKey.findMany({
    where: { user_id: user.id },
    orderBy: { created_at: "desc" },
    select: { id: true, name: true, key_prefix: true, scopes: true, created_at: true, last_used_at: true, expires_at: true, revoked_at: true },
  });

  return (
    <main style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header style={{ padding: "1.5rem 2rem", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--glass-border)", background: "var(--glass-bg)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Image src="/logo.png" alt="Zyphor Logo" width={32} height={32} style={{ height: "32px", width: "auto" }} />
          <Link href="/" style={{ textDecoration: "none", color: "inherit" }}><h1 style={{ fontSize: "1.25rem", fontWeight: 700 }}>Zyphor</h1></Link>
        </div>
        <Link href="/dashboard" className="btn btn-secondary" style={{ padding: "0.5rem 1rem", border: "none", background: "transparent" }}>
          <ArrowLeft size={16} /> Back to Vault
        </Link>
      </header>

      <div style={{ flex: 1, padding: "clamp(1rem, 4vw, 2rem)", maxWidth: 900, margin: "0 auto", width: "100%" }}>
        <h2 className="title-gradient" style={{ fontSize: "2.25rem", fontWeight: 700, marginBottom: "0.5rem" }}>API Access</h2>
        <p style={{ color: "var(--text-secondary)", marginBottom: "1.5rem" }}>
          Create keys for trusted server apps to create encrypted transfers. Keys are shown once and stored as hashes.
        </p>
        <ApiKeyManager initialKeys={apiKeys.map((key) => ({ ...key, created_at: key.created_at.toISOString(), last_used_at: key.last_used_at?.toISOString() ?? null, expires_at: key.expires_at?.toISOString() ?? null, revoked_at: key.revoked_at?.toISOString() ?? null }))} />
        <p style={{ color: "var(--text-secondary)", marginTop: "1.5rem" }}>
          Read the <Link href="/docs/api" style={{ color: "var(--accent-blue)" }}>API guide</Link>, open <Link href="/docs/api/swagger" style={{ color: "var(--accent-blue)" }}>Swagger UI</Link>, or view <Link href="/api-status" style={{ color: "var(--accent-blue)" }}>live API status</Link>. Never put an API key in browser JavaScript or a public repository.
        </p>
      </div>
    </main>
  );
}
