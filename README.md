# Zyphor

**Zyphor 5.21.33** is a Next.js App Router application by J Industries. This repository includes file sharing, account authentication, messaging, calls, notes, tasks, calendars, and early Vault interfaces. Module status is described in [project documentation](./project_documentation.md); several screens remain prototypes.

## Stack

- Next.js 16, React 18, TypeScript, Node.js 24
- Prisma 7 with PostgreSQL and versioned migrations
- NextAuth JWT sessions, Supabase Auth for email/password, Google/GitHub OAuth
- Chunked, encrypted file storage in Prisma Postgres
- Browser-side AES-256-GCM encryption with PBKDF2 (SHA-512)
- Database-backed signaling for WebRTC

## Local development

1. Use Node 24 and install the locked dependencies:

   ```sh
   npm ci
   ```

2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `NEXTAUTH_SECRET`, Supabase Auth values, and Turnstile values. For the connected Vercel Prisma Postgres database, link the project with `vercel link` and pull its environment with `vercel env pull .env.development.local`. For Docker Compose, set `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, and a matching URL in `DOCKER_DATABASE_URL`.
3. Apply Prisma migrations to a new database:

   ```sh
   npx prisma migrate deploy
   ```

4. Start the app:

   ```sh
   npm run dev
   ```

## Zyphor Files

The browser encrypts each file before upload, then sends ciphertext to the app in 3 MiB chunks. Prisma Postgres stores those chunks as `BYTEA` rows; PostgreSQL cascades them when a share is deleted or expires. Downloads are authorized by the application and streamed from PostgreSQL through a Node.js route. The route requires a short-lived download reservation; the last allowed reservation is held transactionally until completion. File contents remain encrypted in the database.

New uploads allow up to 10 files per transfer, 50 MiB per file, and a share lifetime of at most one year from creation. Expired shares are removed by scheduled cleanup; burn-after-download shares have their file bytes shredded after the successful download. `GET /api/storage/usage` reports the authenticated owner’s PostgreSQL file totals.

Existing files whose encrypted bytes are already in PostgreSQL remain readable. The storage migration marks those records as Prisma Postgres files without rewriting or deleting their bytes. Records that depended on Blob but have no retained PostgreSQL bytes are marked unavailable; restoring those requires recovering their source bytes first.

## Developer API

Signed-in users can create and revoke account-bound API keys at `/dashboard/api-keys`. Each key is displayed once, stored as a SHA-256 hash, supports read/write/delete scopes, expires by default after 90 days, and can be revoked immediately. Keep keys in a trusted server environment; browser or mobile bundles are public and must not contain them.

The public transfer API at `/docs/api` creates transfers, accepts pre-encrypted AES-GCM file chunks, finalizes and lists transfers, and can delete a transfer. API clients must encrypt on their side using the app’s PBKDF2-SHA-512/AES-256-GCM format. The API never receives the password; append it to the returned share URL as a fragment only after upload completes. `examples/node-api-upload.mjs` is a runnable Node.js example that encrypts locally, uploads 3 MiB chunks, and prints a share link. The API uses the same 50 MiB-per-file, 10-file, and storage quota limits as the web uploader. Abandoned pending API transfers are removed after 24 hours by scheduled cleanup.

## Database migrations

For a new database, `npx prisma migrate deploy` applies the initial schema and all additive migrations, including API-key storage.

For an existing database with no Prisma migration history, first back it up and verify that its schema matches the committed pre-storage Prisma schema. Only after that verification, mark the initial baseline as applied and deploy the additive migration:

```sh
npx prisma migrate resolve --applied 20261206000000_0_initial
npx prisma migrate deploy
```

Do not mark the baseline as applied if the existing schema differs. The repository cannot verify a production database without its connection and a reviewed schema diff. `prisma/schema.prisma` is authoritative; the older hand-written SQL file is deprecated.

## Vercel deployment

- Set the project’s Node.js version to 24.x (also declared in `package.json`).
- Configure `DATABASE_URL` with the database provider’s pooled URL when available. `PG_POOL_MAX` defaults to 3 per function instance; account for total Vercel function concurrency in the database connection budget.
- Connect the existing Prisma Postgres database to the project and use its pooled `DATABASE_URL` for app traffic. File uploads are chunked below Vercel Function request-size limits and written to PostgreSQL.
- For P2P transfers across restrictive networks, configure either a Coturn REST-auth server or Cloudflare Realtime TURN. Coturn uses `use-auth-secret`, `TURN_SHARED_SECRET`, and its `turn:`/`turns:` endpoints in server-only `TURN_URLS`. For Cloudflare, set `TURN_PROVIDER=cloudflare`, `TURN_KEY_ID`, and `TURN_KEY_API_TOKEN`; the server requests short-lived ICE credentials and never sends the long-lived key to browsers. Without a relay, transfers can only use direct STUN connectivity.
- Configure `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_ENFORCE=true`, and allowed Turnstile hostnames. OAuth client values are needed only for the providers enabled in the UI.
- Set a high-entropy `CRON_SECRET`; the daily `/api/cron/cleanup` route requires `Authorization: Bearer $CRON_SECRET`. The Hobby plan allows once-daily cron jobs, and Vercel schedules use UTC.
- Run `npx prisma migrate deploy` after verifying the database baseline and before serving traffic.
- Check `/api/health` after deployment. It verifies database reachability and reports `prisma-postgres` as the file storage provider.
- File uploads reserve space against `FILE_STORAGE_QUOTA_BYTES` (default 1 GB). The dashboard also reports the current database's physical size against `DATABASE_STORAGE_QUOTA_BYTES` (default 2 GB for the observed Prisma Postgres Free plan). Both meters alert at 80%. Prisma plan capacity can be shared across databases in a workspace, so also monitor workspace usage in Prisma Console and lower the app limits if other databases use that capacity.
- Stale `PENDING` uploads older than 24 hours are removed by the existing daily `/api/cron/cleanup` job. Deleting those file records also deletes their chunk rows.

## Encrypted database backups

The daily GitHub Actions workflow in `.github/workflows/database-backup.yml` creates a compressed custom-format `pg_dump`, encrypts it with AES-256-GCM, and stores the ciphertext as a private GitHub Actions artifact for 30 days. It fails clearly until these GitHub Actions repository secrets are configured:

- `DATABASE_URL`: a direct (non-pooled) Prisma Postgres connection URL that permits `pg_dump`.
- `BACKUP_ENCRYPTION_KEY`: 64 hex characters generated with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Store the same key in a separate secure password manager; do not commit it.

To verify recovery in GitHub Actions, also add `RESTORE_TARGET_DATABASE_URL` for a separate, empty scratch database whose name includes `scratch` or `restore`. From Actions, run **Verify encrypted database restore** with the run ID of a successful backup. The restore script refuses the source database and production-looking target names; it does not drop existing tables. Review restored table counts before treating a recovery test as complete. The workflow receives the database URLs and encryption key, so use a dedicated scratch database and review repository Actions access.

For a local recovery test, install `pg_restore`, set `DATABASE_URL`, `RESTORE_TARGET_DATABASE_URL`, `RESTORE_CONFIRMATION=restore-to-scratch`, and the same key, then run `npm run restore:database -- <backup-file>`.

## Validation

```sh
npx prisma validate
npx prisma generate
npx tsc --noEmit
npm run lint
npm run test
npm run build
```

The unit suite covers browser file encryption/decryption and tamper rejection, upload metadata validation, and download policy. It does not substitute for database integration tests, chunked upload/download journeys, two-browser WebRTC testing, or load testing. Those require service credentials and/or live browsers.

## Docker and Jenkins

Docker Compose reads runtime secrets from `.env`; the database port is bound to localhost. The container entrypoint runs `prisma migrate deploy`, so existing database baselining must be completed before starting the web container. Configure Jenkins with a Node 24 installation named `node-24-lts`; registry publishing remains opt-in through the Jenkins parameters.
