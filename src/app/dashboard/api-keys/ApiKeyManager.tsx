"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, RotateCcw, ShieldCheck } from "lucide-react";
import { withCsrfHeaders } from "@/lib/csrf-client";

type ApiKeyItem = {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
};

const AVAILABLE_SCOPES = [
  { id: "transfers:read", label: "Read transfers" },
  { id: "transfers:write", label: "Create and upload transfers" },
  { id: "transfers:delete", label: "Delete transfers" },
];

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : "Never";
}

export default function ApiKeyManager({ initialKeys }: { initialKeys: ApiKeyItem[] }) {
  const router = useRouter();
  const [keys, setKeys] = useState(initialKeys);
  const [name, setName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState(90);
  const [scopes, setScopes] = useState(["transfers:read", "transfers:write"]);
  const [createdSecret, setCreatedSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const toggleScope = (scope: string) => {
    setScopes((current) => current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]);
  };

  const createKey = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    setCreatedSecret("");
    try {
      const response = await fetch("/api/api-keys", {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ name, expiresInDays, scopes }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "Could not create the API key.");
      setCreatedSecret(payload.secret);
      setKeys((current) => [payload.apiKey as ApiKeyItem, ...current]);
      setName("");
      setMessage("API key created. Copy it now; it will not be shown again.");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the API key.");
    } finally {
      setBusy(false);
    }
  };

  const revokeKey = async (key: ApiKeyItem) => {
    if (busy || key.revoked_at || !window.confirm(`Revoke “${key.name}”? Apps using this key will stop working.`)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/api-keys?id=${encodeURIComponent(key.id)}`, {
        method: "DELETE",
        headers: withCsrfHeaders(),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "Could not revoke the API key.");
      const revokedAt = new Date().toISOString();
      setKeys((current) => current.map((item) => item.id === key.id ? { ...item, revoked_at: revokedAt } : item));
      setMessage(`“${key.name}” has been revoked.`);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not revoke the API key.");
    } finally {
      setBusy(false);
    }
  };

  const copySecret = async () => {
    try {
      await navigator.clipboard.writeText(createdSecret);
      setMessage("API key copied to clipboard.");
    } catch {
      setError("Clipboard access failed. Select and copy the key manually.");
    }
  };

  return (
    <>
      <section className="glass-panel" style={{ padding: "1.5rem", borderRadius: "var(--radius-lg)", marginBottom: "1.5rem" }}>
        <h3 style={{ marginTop: 0, display: "flex", alignItems: "center", gap: "0.5rem" }}><KeyRound size={20} /> Create an API key</h3>
        <form onSubmit={createKey} style={{ display: "grid", gap: "1rem" }}>
          <label style={{ display: "grid", gap: "0.4rem" }}>
            <span>Key name</span>
            <input className="input-field" maxLength={64} required value={name} onChange={(event) => setName(event.target.value)} placeholder="My upload integration" />
          </label>
          <label style={{ display: "grid", gap: "0.4rem", maxWidth: 320 }}>
            <span>Expires after</span>
            <select className="input-field" value={expiresInDays} onChange={(event) => setExpiresInDays(Number(event.target.value))}>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
              <option value={180}>180 days</option>
              <option value={365}>1 year</option>
              <option value={0}>Never</option>
            </select>
          </label>
          <fieldset style={{ border: "1px solid var(--glass-border)", borderRadius: "var(--radius-sm)", padding: "0.75rem 1rem" }}>
            <legend>Permissions</legend>
            <div style={{ display: "grid", gap: "0.6rem" }}>
              {AVAILABLE_SCOPES.map((scope) => (
                <label key={scope.id} style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
                  <input type="checkbox" checked={scopes.includes(scope.id)} onChange={() => toggleScope(scope.id)} />
                  {scope.label}
                </label>
              ))}
            </div>
          </fieldset>
          <button type="submit" className="btn btn-primary" disabled={busy || scopes.length === 0} style={{ justifySelf: "start" }}>
            {busy ? "Working…" : "Create API key"}
          </button>
        </form>
        {createdSecret && (
          <div style={{ marginTop: "1rem", padding: "1rem", border: "1px solid #f59e0b", borderRadius: "var(--radius-sm)", background: "rgba(245,158,11,0.08)" }}>
            <strong style={{ display: "block", marginBottom: "0.5rem" }}>Copy this key now. It is only shown once.</strong>
            <code style={{ display: "block", overflowWrap: "anywhere", userSelect: "all", marginBottom: "0.75rem" }}>{createdSecret}</code>
            <button type="button" className="btn btn-secondary" onClick={copySecret}><Copy size={16} /> Copy key</button>
          </div>
        )}
      </section>

      {error && <p role="alert" style={{ color: "#ef4444" }}>{error}</p>}
      {message && <p role="status" aria-live="polite" style={{ color: "var(--text-secondary)" }}>{message}</p>}

      <section className="glass-panel" style={{ padding: "1.5rem", borderRadius: "var(--radius-lg)" }}>
        <h3 style={{ marginTop: 0, display: "flex", alignItems: "center", gap: "0.5rem" }}><ShieldCheck size={20} /> Your API keys</h3>
        {keys.length === 0 ? <p style={{ color: "var(--text-secondary)" }}>No API keys yet.</p> : (
          <div style={{ display: "grid", gap: "0.75rem" }}>
            {keys.map((key) => (
              <article key={key.id} style={{ border: "1px solid var(--glass-border)", borderRadius: "var(--radius-sm)", padding: "1rem", display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "1rem" }}>
                <div style={{ minWidth: 0 }}>
                  <strong>{key.name}</strong> <code style={{ color: "var(--text-secondary)" }}>{key.key_prefix}…</code>
                  <div style={{ color: "var(--text-secondary)", fontSize: "0.85rem", marginTop: "0.35rem" }}>
                    Permissions: {key.scopes.join(", ")}<br />
                    Created {formatDate(key.created_at)} · Last used {formatDate(key.last_used_at)} · Expires {formatDate(key.expires_at)}
                  </div>
                  {key.revoked_at && <span style={{ color: "#fca5a5", fontSize: "0.85rem" }}>Revoked {formatDate(key.revoked_at)}</span>}
                </div>
                {!key.revoked_at && (
                  <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => revokeKey(key)} style={{ color: "#fca5a5" }}>
                    <RotateCcw size={16} /> Revoke
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
