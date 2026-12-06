import { getUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, FolderLock } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function VaultPage() {
  const sessionUser = await getUser();
  if (!sessionUser) redirect("/login");

  return (
    <main style={{ minHeight: "100vh", background: "var(--bg-main)" }}>
      <header style={{ padding: "1rem 2rem", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid var(--glass-border)", background: "var(--glass-bg)" }}>
        <h1 style={{ fontSize: "1.25rem", fontWeight: "700" }}>Zyphor Vault</h1>
        <Link href="/dashboard" className="btn btn-secondary" style={{ padding: "0.5rem 1rem", border: "none", background: "transparent" }}>
          <ArrowLeft size={16} /> Dashboard
        </Link>
      </header>
      <section style={{ maxWidth: "760px", margin: "5rem auto", padding: "2rem", textAlign: "center" }}>
        <FolderLock size={42} color="var(--accent-blue)" style={{ margin: "0 auto 1rem" }} />
        <h2 style={{ fontSize: "1.5rem", marginBottom: "0.75rem" }}>Vault storage is not connected</h2>
        <p style={{ color: "var(--text-secondary)", lineHeight: 1.6 }}>
          The current Vault endpoints only save encrypted metadata. Encrypted file upload, retrieval, and key recovery are not implemented, so this page does not show sample files or offer inactive controls.
        </p>
      </section>
    </main>
  );
}
