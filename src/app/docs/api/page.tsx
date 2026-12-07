import Link from "next/link";

const blockStyle = { overflowX: "auto" as const, padding: "1rem", borderRadius: "var(--radius-sm)", background: "rgba(0,0,0,0.35)", border: "1px solid var(--glass-border)" };

export default function ApiDocsPage() {
  return (
    <main style={{ minHeight: "100vh", maxWidth: 980, margin: "0 auto", padding: "clamp(1rem, 4vw, 3rem)", color: "var(--text-primary)" }}>
      <header style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem", alignItems: "center", marginBottom: "2rem" }}>
        <Link href="/" style={{ color: "inherit", textDecoration: "none", fontWeight: 700 }}>Zyphor API</Link>
        <nav aria-label="API tools" style={{ display: "flex", flexWrap: "wrap", gap: ".6rem" }}>
          <Link href="/api-status" className="btn btn-secondary">Live API status</Link>
          <Link href="/docs/api/swagger" className="btn btn-secondary">Swagger UI</Link>
          <Link href="/dashboard/api-keys" className="btn btn-primary">Manage API keys</Link>
        </nav>
      </header>
      <article className="glass-panel" style={{ padding: "clamp(1.25rem, 4vw, 2.5rem)", borderRadius: "var(--radius-lg)" }}>
        <h1 className="title-gradient" style={{ fontSize: "2.5rem", marginTop: 0 }}>Transfers API</h1>
        <p style={{ color: "var(--text-secondary)", lineHeight: 1.7 }}>
          Use a Zyphor API key from a trusted server app to create an encrypted transfer, upload ciphertext in chunks, and get a share link. Keys are account-bound, scoped, expiring, and shown only once.
        </p>
        <div role="note" style={{ borderLeft: "3px solid #f59e0b", padding: "0.75rem 1rem", margin: "1rem 0", background: "rgba(245,158,11,0.08)" }}>
          Keep API keys on your server. Never include them in a public website or mobile app bundle. Encrypt file contents on the client before uploading; Zyphor stores the ciphertext and never receives the password.
        </div>

        <h2>Authentication</h2>
        <p>Send the key in an authorization header. The complete key is displayed once when created; only its hash is stored by Zyphor.</p>
        <pre style={blockStyle}><code>{`Authorization: Bearer zyp_live_...`}</code></pre>

        <h2>Endpoints</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
            <thead><tr><th style={{ padding: "0.75rem" }}>Method</th><th style={{ padding: "0.75rem" }}>Path</th><th style={{ padding: "0.75rem" }}>Permission</th><th style={{ padding: "0.75rem" }}>Purpose</th></tr></thead>
            <tbody>
              <tr><td>POST</td><td><code>/api/v1/transfers</code></td><td>transfers:write</td><td>Create a pending transfer and register encrypted file metadata.</td></tr>
              <tr><td>PUT</td><td><code>/api/v1/transfers/:id/files/:fileId/chunks/:index</code></td><td>transfers:write</td><td>Upload one binary ciphertext chunk (3 MiB maximum).</td></tr>
              <tr><td>POST</td><td><code>/api/v1/transfers/:id/files/:fileId/complete</code></td><td>transfers:write</td><td>Verify all chunks for a file arrived.</td></tr>
              <tr><td>POST</td><td><code>/api/v1/transfers/:id/complete</code></td><td>transfers:write</td><td>Activate the transfer after all files are uploaded.</td></tr>
              <tr><td>GET</td><td><code>/api/v1/transfers</code> or <code>/api/v1/transfers/:id</code></td><td>transfers:read</td><td>List or inspect your transfers.</td></tr>
              <tr><td>DELETE</td><td><code>/api/v1/transfers/:id</code></td><td>transfers:delete</td><td>Permanently delete a transfer and its stored chunks.</td></tr>
            </tbody>
          </table>
        </div>

        <h2>Create transfer payload</h2>
        <p>Each file must already be encrypted with AES-256-GCM. Supply the ciphertext size and the 16-byte salt and 12-byte IV as Base64. The service limit is 50 MiB plaintext per file and 10 files per transfer. Set <code>burnAfterDownload</code> to make the link single-use.</p>
        <pre style={blockStyle}><code>{`{
  "expiresInHours": 168,
  "maxDownloads": 0,
  "allowSave": false,
  "authRequired": false,
  "burnAfterDownload": false,
  "alias": "optional-custom-link",
  "files": [{
    "name": "report.pdf",
    "size": 123472,
    "mimeType": "application/octet-stream",
    "salt": "base64-16-byte-salt",
    "iv": "base64-12-byte-iv"
  }]
}`}</code></pre>
        <p>After uploading all file chunks and completing each file, call the transfer completion endpoint. It returns the share URL without a password. Append the locally held password as a URL fragment, for example <code>shareUrl + "#" + password</code>. Fragments are not sent in HTTP requests.</p>

        <h2>Node example</h2>
        <p>The complete Node.js example encrypts a file locally, uploads 3 MiB chunks, and prints a password-bearing share link. It expects <code>ZYPHOR_API_KEY</code> in the server environment.</p>
        <pre style={blockStyle}><code>{`ZYPHOR_API_KEY=zyp_live_... node examples/node-api-upload.mjs ./report.pdf`}</code></pre>

        <h2>Responses and limits</h2>
        <p>List transfers with <code>?limit=50&amp;offset=0</code> (limit 1–100, offset up to 10,000); follow <code>nextOffset</code> while <code>hasMore</code> is true. Successful responses are JSON and include <code>Cache-Control: no-store</code>. Errors use a JSON <code>error</code> field and an HTTP status. API calls are rate-limited per key and client IP. Pending transfers that are abandoned for 24 hours are removed by scheduled cleanup.</p>
      </article>
    </main>
  );
}
