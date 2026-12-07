# Zyphor 5.21.33 — Historical System Audit and Production Readiness

**Assessment date:** 6 December 2026
**Result:** **NOT READY for production**
**Scope:** Repository inspection and code changes in this workspace. No production database, Vercel project, Blob store, OAuth credentials, or two-browser test environment was available.

> **Storage update (7 December 2026):** This report records the 6 December architecture and includes Blob-specific implementation notes and deployment actions that are no longer current. Zyphor Files now stores browser-encrypted file ciphertext in Prisma Postgres using 3 MiB chunks; the active Blob adapter, route, package, and migration script have been removed. Existing PostgreSQL `BYTEA` files remain readable. Blob-only records without retained database bytes are marked unavailable by the new migration. Use [README.md](./README.md) and [project_documentation.md](./project_documentation.md) for current setup and architecture; do not follow the historical Blob setup steps below.

## Executive summary

The original application had no Prisma migration history, stored uploaded file bytes in PostgreSQL, and presented several prototype screens as active products. I added a private Vercel Blob storage path, authorization and lifecycle controls, a compatibility reader for old `BYTEA` files, migrations, basic tests, operational configuration, and updated deployment documentation. I also removed fabricated sample records and corrected the Notes API/key flow.

The repository now passes Prisma validation, TypeScript compilation, 19 unit tests, ESLint (0 errors, 27 warnings at the time of the original audit), and a production Next.js build. Those checks do **not** prove the storage workflow or security controls work against production services. The production schema has not been compared or migrated, Blob callbacks have not been exercised against a real store, the existing leaked credential must be rotated if still active, and major modules still lack end-to-end verification.

## A. Repository audit

### Original architecture and main findings

- Next.js App Router with NextAuth JWT sessions, Supabase Auth for email/password, Prisma 7, and PostgreSQL.
- Active file uploads stored binary content in PostgreSQL `BYTEA`; several queries eagerly included file bytes.
- The repository had no Prisma migration history. Existing SQL and documentation disagreed with the current schema and storage behavior.
- Blob/Supabase storage adapters and documentation were inconsistent with the active path.
- Vault, Tasks, Calendar, and Chat screens contained invented records, inactive controls, or simulated decryption. Notes had no reliable persisted IV contract and silently generated a replacement key when its local key was missing.
- The NextAuth redirect callback was broader than necessary. Rate limiting trusted forwarded IP headers incorrectly and used a non-atomic count/write flow. Link saving did not enforce `allow_save`.
- A history scan found a credential-shaped Supabase service-role value in eight commits. It is not reproduced here. Removing it from the current example does not revoke it.

### Changes implemented

- Added `src/lib/storage/` with a provider boundary, private Vercel Blob adapter, upload validation, cleanup, and a read-only Postgres legacy adapter.
- Added authenticated, path-scoped presigned uploads, private-Blob download streaming, metadata endpoints, download reservations/completion, burn/expiry lifecycle handling, orphan cleanup, usage reporting, and `/api/health`.
- Kept `File.data` for backward compatibility and old downloads. New transfers use Blob metadata; the legacy copy script uploads and verifies records but deliberately does not delete database bytes.
- Added a generated initial Prisma baseline, additive Blob/download lifecycle migration, and additive Notes IV migration. Production application of these migrations is not verified.
- Added transactional download reservation logic, download logs, rate-limit serialization and cleanup, safer IP selection, save-policy enforcement, and narrowed authentication redirects.
- Migrated Next 16 routing from `middleware.ts` to `src/proxy.ts`; moved build to Webpack for this Windows workspace and removed build-time Google Fonts fetching.
- Added Node 24 configuration, a capped Prisma pool, Docker/Jenkins updates, placeholder-only `.env.example`, `vercel.json`, and deployment/migration guidance.
- Replaced false Vault/Tasks/Calendar samples with accurate status/read views. Chat now uses stored, non-extractable device private keys, JWK-compatible key import, and per-recipient message key wrapping. Notes store non-extractable AES keys in IndexedDB and save the IVs required to decrypt them; a missing or invalid key locks the editor instead of overwriting ciphertext.
- Removed unreferenced active write adapters and updated README and project documentation.

### Significant changed areas

- **Storage and lifecycle:** `src/lib/storage/`, `src/app/api/upload/`, `src/app/api/download/`, `src/app/api/cron/cleanup/`, `src/app/api/storage/usage/`
- **Database:** `prisma/schema.prisma`, `prisma/migrations/`, `src/lib/db.ts`
- **Security and routing:** `src/lib/auth.ts`, `src/lib/rate-limit.ts`, `src/lib/security.ts`, `src/proxy.ts`, `next.config.mjs`
- **Modules:** `src/app/chat/`, `src/app/dashboard/notes/`, `src/app/dashboard/tasks/`, `src/app/dashboard/calendar/`, `src/app/dashboard/vault/`
- **Deployment and guidance:** `Dockerfile`, `docker-compose.yml`, `Jenkinsfile`, `.env.example`, `vercel.json`, `README.md`, `project_documentation.md`
- **Tests:** `src/lib/__tests__/`, `src/lib/storage/__tests__/`, `tsconfig.tests.json`

Removed unused `src/lib/postgres-storage.ts`, `src/lib/supabase-storage.ts`, and the old `src/middleware.ts` convention file.

## B. Feature verification matrix

“Verified” below means verified by repository inspection or the listed local checks, not by a live production service.

| Module | Frontend | Backend | Database | Security | Test result |
|---|---|---|---|---|---|
| Authentication | Login/register and providers present | NextAuth JWT plus Supabase Auth remain; protected routes use session identity | Users, accounts, sessions | Redirect handling tightened; full OAuth, reset, verification, account-linking and invalidation flows not integration-tested | Build/type checks only |
| File sharing | Browser encrypt/decrypt and sharing screens present | New uploads use presigned private Blob path; authorized download and lifecycle endpoints added; old `BYTEA` rows read through compatibility code | Metadata, reservations, logs and cleanup state added; legacy bytes retained | Input validation, ownership checks, expiry/burn state, atomic reservation path | 3 crypto tests plus policy/validation tests; no real Blob/DB or concurrent-download test |
| Vercel Blob | Upload client path implemented | Private Blob SDK integration and health/config checks | Blob pathname/provider/status metadata | Private reads require authenticated app route; upload tokens are scoped and short-lived | SDK API reviewed; no live store test |
| WebRTC / P2P | Transfer and call screens exist | Signaling and call endpoints exist; the file-transfer flow can issue Coturn REST-auth credentials | Signals, calls and call signals | Ownership/membership behavior needs live negative tests; TURN/NAT behavior depends on configured relay credentials | No two-browser or network traversal test |
| Direct/group chat | Direct message UI encrypts to the sender and recipient keys; group screen remains separate | Message persistence and key APIs exist | Conversations, messages, groups and memberships | Device private key is stored locally; public-key fingerprint verification/key transparency is absent | No browser crypto, multi-device, group, or two-account integration test |
| Calls | Call interface exists | Call lifecycle/signaling endpoints exist | Calls and signals | Call permissions and cleanup need live verification | Not tested in browsers |
| Notes | Create/edit path now carries ciphertext and IVs; editor locks on missing key | Owner/write-access routes present | IV columns added additively; AES key stored in browser IndexedDB | Local key is non-extractable and not backed up; losing browser data makes the note unrecoverable; sharing UI removed | Build/type checks only; no database test |
| Vault | Truthful unavailable state; no fake files or inactive controls | Folder/file metadata endpoints exist | Vault metadata models exist | Actual file storage, upload, download, encryption and recovery are not implemented | Not functional end-to-end |
| Tasks | Reads actual board/column/task counts and encrypted placeholders | Board/item APIs exist | Task tables exist | Board ownership checks exist; task title crypto and full CRUD UI are incomplete | Build/type checks only; no API/DB tests |
| Calendar | Month preview states it does not load events | Calendar/event CRUD APIs exist | Calendar and event tables exist | Ownership checks exist; timezone/date-range behavior needs testing | UI/API integration not tested |

## C. Local validation results

| Command/check | Result |
|---|---|
| `npx prisma validate` | Pass |
| `npx prisma generate` | Pass (Prisma Client 7.9.0) |
| `npx tsc --noEmit` | Pass after the final Chat type fix |
| `npm run test` | Pass: 12 tests, 0 failures, 0 skipped |
| `npm run lint` | Exit 0: 0 errors, 27 warnings (mostly existing React effect, image, and render-purity warnings) |
| `npm run build` | Pass: Next.js 16 Webpack production build, static generation and route collection completed |
| `git diff --check` | Pass; Git reports line-ending conversion notices only |
| `docker compose config --quiet` | Pass with temporary dummy values; the real local `.env` is not configured and was not read |
| `npm audit` | Could not reach npm registry due DNS/network failure; current dependency advisory status remains unknown |
| Database migration/live Blob/Playwright/WebRTC/load tests | Not run; no service credentials or test environment |

The unit suite covers AES-GCM file round-trip/tamper rejection and unique salt/IV, download eligibility/limits, filename and upload metadata validation, Blob path constraints, and provider fail-closed selection. It does not test API routes against PostgreSQL or Vercel Blob.

No performance measurements or 10/50/100/300-user load tests were performed.

## D. Deployment readiness and migration actions

1. Rotate/revoke the historical Supabase service-role credential if it could still be valid. Coordinate any Git-history rewrite with all repository users; current-file removal alone is insufficient.
2. Back up production PostgreSQL and compare its schema with the committed pre-storage baseline. Only after a reviewed match, mark `20261206000000_0_initial` applied and run `npx prisma migrate deploy`. The storage and Notes IV migrations are additive. Do not run the baseline command against an unverified schema.
3. Connect a **private** Vercel Blob store, configure project OIDC (preferred) or a server-only read/write token, and configure the signed-upload callback verification key. The Blob code follows the current `issueSignedToken`, `handleUploadPresigned`, and `uploadPresigned` SDK surface. See [Vercel Private Storage](https://vercel.com/docs/vercel-blob/private-storage) and the [Blob JS SDK reference](https://vercel.com/docs/vercel-blob/using-blob-sdk).
4. Set `DATABASE_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, Supabase Auth values, Turnstile site/secret values and production hostnames, Blob configuration, `CRON_SECRET`, and enabled OAuth provider credentials. Keep all secrets server-side. `/api/health` reports database reachability and Blob configuration; it does not verify a live Blob write/read.
5. Node 24 is declared in `package.json`, Docker and Jenkins. Vercel lists 24.x as a supported default runtime; see [supported Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions). Vercel Cron currently runs in UTC and is listed on all plans; see [Cron Jobs](https://vercel.com/docs/cron-jobs).
6. Before launch, run staging workflows with real services: upload/decrypt/download, bad credentials and cross-user access, password/login restrictions, final concurrent download, burn-after-download, expiry cleanup, failed Blob callback/retry, backup/restore, chat key setup across two accounts, calls and P2P across networks, then representative load tests.

Private Blob delivery through Functions is appropriate for this implementation’s 50 MiB-per-file cap. Vercel’s private-storage guidance says it does not recommend serving files over 100 MB through private stores unless traffic is low; see [Private Storage guidance](https://vercel.com/docs/vercel-blob/private-storage).

## E. Remaining issues by severity

### Critical

- Historical credential-shaped service-role value: rotate/revoke if still active and assess Git history exposure.
- Production database schema and migrations have not been compared or applied. A production baseline mismatch could make migration unsafe.
- Blob credentials/store and signed callback have not been tested against a real Vercel project. File sharing is not yet production-verified.

### High

- No integration or end-to-end suite for upload/download authorization, reservation races, burn behavior, cleanup, or legacy migration.
- No real browser tests for Chat, Calls, or WebRTC. Chat public keys are not protected by fingerprint verification/key transparency. Device-local keys have no recovery or multi-device synchronization.
- Vault is metadata-only. Tasks and Calendar have backend endpoints but incomplete interfaces. Notes key loss is permanent; note sharing/recovery is not available.
- Authentication configuration and account lifecycle need live tests, including OAuth callback/account linking and Turnstile behavior on deployed hosts.
- Dependency audit could not run because the npm registry was unreachable. No current vulnerability-free claim is justified.

### Medium / low

- ESLint still reports 27 warnings. Existing explicit `any` uses remain in authentication callbacks, profile/chat-adjacent code and several API handlers; they were not broadly rewritten during this audit.
- CSP still permits inline scripts/styles in some contexts; nonce-based tightening and a browser regression review remain.
- The Postgres pool cap is per function instance; total concurrency must be budgeted with the chosen database plan.
- No load, memory, latency, backup/restore, or incident recovery measurements were performed.

## Final production assessment

**NOT READY — critical issues remain.** Code-level checks and the production build pass, and the new storage path is in place. Production readiness cannot be claimed until the credential is rotated, the production schema is reviewed and migrated safely, a live private Blob store and database pass integration tests, and the missing module/browser/load checks are completed.
