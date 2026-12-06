# Zyphor — Product and implementation status

**Version:** 5.21.33  
**Organization:** J Industries
**Status reviewed:** 6 December 2026

## Architecture

Zyphor is a Next.js App Router application using TypeScript, Node.js 24, Prisma 7, and PostgreSQL. Authentication combines NextAuth JWT sessions, Supabase Auth for email/password, and Google/GitHub OAuth. New Zyphor Files uploads use private Vercel Blob. The browser encrypts files with Web Crypto AES-256-GCM and PBKDF2-SHA-512; the server stores file metadata and authorization state. A temporary read-only PostgreSQL BYTEA bridge remains for existing shares until the operator migrates and verifies them.

The application includes database-backed CRUD/signaling routes for several other modules, but the presence of a route or screen does not mean its complete user journey has been verified. See the matrix below.

## Module status

| Module | Current implementation | Assessment |
|---|---|---|
| Authentication | Registration and credential login call Supabase Auth; NextAuth creates JWT sessions and Google/GitHub OAuth identities. | Partial. No password reset or email verification UI; no live provider integration test. The former broad redirect allowlist was removed. |
| Zyphor Files | Browser encryption, signed private Blob uploads, metadata rows, authorized streaming downloads, reservations, share settings, cleanup, and usage endpoint. | Main product path implemented in code. Unit tests cover crypto and pure policy only; live Blob/DB migration and browser flow are unverified. Legacy PostgreSQL reads remain transitional. |
| Vercel Blob | Provider abstraction, private reads, scoped upload tokens, error retry handling, metadata sync, cleanup pagination, and resumable legacy copy script. | Implemented but not live-tested. Requires a private store, OIDC or token, and callback verification configuration. |
| WebRTC transfer | P2P UI, database signaling, and server-issued Coturn REST-auth credentials are implemented. | Partial. Requires `TURN_URLS` and `TURN_SHARED_SECRET` for relay fallback; no two-browser test was run. |
| Direct/group chat | Direct-message UI encrypts message content for both registered participant keys; private identity keys are saved as non-extractable CryptoKeys in IndexedDB. | Direct messaging is implemented in code but not browser-tested. Public-key fingerprint verification, key transparency, multi-device recovery, real-time delivery, and full group-chat behavior are not implemented or verified. |
| Calls | Call and signaling APIs plus a call UI exist; camera/microphone permissions now allow same-origin use. | Partial. No live media call, reconnect, or TURN test. |
| Notes | Note API stores encrypted title/content plus IVs; the editor and creation flow use a non-extractable AES key in browser IndexedDB. | Basic create/read/edit code is present but not DB-tested. There is no key export, recovery, or sharing flow; losing browser storage makes notes unreadable. |
| Vault | Schema and folder/file metadata APIs exist. | Metadata-only. The interface clearly states that file upload, download, and key recovery are not connected. |
| Tasks | Board/item APIs exist; pages display actual board/column/task counts and encrypted task placeholders. | Read-only interface; create/edit/delete UI and title decryption are not connected. |
| Calendar | Calendar/event APIs exist; the UI displays a month preview. | The page does not fetch events or expose CRUD controls. Timezone behavior and API flows were not end-to-end tested. |
| Password manager | No production UI/API implementation found. | Not implemented. |

## File encryption and download behavior

- Files are encrypted in the browser with AES-256-GCM; a per-file salt and IV are generated with Web Crypto.
- Password-derived AES keys use PBKDF2-SHA-512 with 100,000 iterations. The key is not sent to the upload API; the link secret is carried client-side.
- The server validates ciphertext size, MIME syntax, filename, salt/IV lengths, authenticated ownership, and Blob path/size on completion.
- Download reservations serialize on the parent link row, so one active reservation consumes the last available slot while a client downloads. Completion is counted after the browser reports that the ciphertext was downloaded and decrypted; a browser can still abandon a transfer, in which case the reservation expires after five minutes.
- Burned and expired links become unavailable immediately and the scheduled job removes storage objects later. Blob objects also have a 366-day TTL on newly uploaded files; link expiry is capped at one year from creation so an owner cannot extend a link beyond its Blob retention.

## Development and deployment

Follow [README.md](./README.md) for setup, environment variables, migration/baselining, Vercel, and Docker instructions. Prisma migrations are the schema deployment mechanism. The baseline migration was generated from the committed pre-storage Prisma schema; existing production databases must be backed up and compared to that baseline before marking it applied. No production migration was applied during this audit.

The cleanup Cron is configured daily at 00:00 UTC and requires `CRON_SECRET`, matching the Vercel Hobby plan's once-daily limit. The `/api/health` endpoint checks database reachability and Blob configuration only; it does not probe Blob reads or writes.

## Security notes

- `.env.example` now contains placeholders only; the service-role value previously present in tracked history must be rotated/revoked, and operators should remove it from repository history using their normal coordinated process.
- The database rate limiter serializes identical counters with a PostgreSQL advisory transaction lock, prioritizes the platform-provided Vercel client IP header, and removes expired rate-limit rows during cleanup.
- CSP retains `unsafe-inline` for the current Next.js/Turnstile UI; production `unsafe-eval` is removed. A nonce-based script policy remains future hardening work.
- AES key derivation iteration count is fixed for compatibility with old shared files; changing it requires a versioned ciphertext format and migration.
- Completed downloads now write the existing `DownloadLog` model with an optional user and the best available client IP. General audit/security-event tables are still not implemented.
