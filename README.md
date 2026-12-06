# Zyphor

**Zyphor 5.21.33** is a Next.js App Router application by J Industries. This repository includes file sharing, account authentication, messaging, calls, notes, tasks, calendars, and early Vault interfaces. Module status is described in [project documentation](./project_documentation.md); several screens remain prototypes.

## Stack

- Next.js 16, React 18, TypeScript, Node.js 24
- Prisma 7 with PostgreSQL and versioned migrations
- NextAuth JWT sessions, Supabase Auth for email/password, Google/GitHub OAuth
- Private Vercel Blob for new Zyphor Files uploads
- Browser-side AES-256-GCM encryption with PBKDF2 (SHA-512)
- Database-backed signaling for WebRTC

## Local development

1. Use Node 24 and install the locked dependencies:

   ```sh
   npm ci
   ```

2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `NEXTAUTH_SECRET`, Supabase Auth values, Turnstile values, and access to a **private** Vercel Blob store. For Docker Compose, also set `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, and a matching URL in `DOCKER_DATABASE_URL`.
3. Apply Prisma migrations to a new database:

   ```sh
   npx prisma migrate deploy
   ```

4. Start the app:

   ```sh
   npm run dev
   ```

Private Blob uploads require a configured store. On Vercel, connect a private Blob store to the project and use its OIDC integration. For local development, use a private-store `BLOB_READ_WRITE_TOKEN`; configure the signed-upload callback key and a public callback URL if the local workflow requires one.

## Zyphor Files

The browser encrypts each file before upload. The browser receives a short-lived, path-scoped upload token and sends encrypted bytes directly to private Blob, avoiding Vercel Function request-body limits. PostgreSQL stores link/file metadata, lifecycle state, and Blob path/URL metadata. Downloads are authorized by the application and streamed from private Blob through a Node.js route. The route requires a short-lived download reservation; the last allowed reservation is held transactionally until completion.

New uploads allow up to 10 files per transfer, 50 MiB per file, and a share lifetime of at most one year from creation. Expired and burned shares are scheduled for cleanup. `GET /api/storage/usage` reports the authenticated owner’s Blob metadata totals.

Existing shares that still have PostgreSQL `BYTEA` data remain readable through a read-only compatibility bridge. To copy those files into private Blob, back up the database first, configure `DATABASE_URL` and Blob access, then run:

```sh
npm run migrate:legacy-files
```

The migration uploads and verifies each object before updating its metadata. It deliberately retains the original database bytes; verify migrated links and create a separate, reviewed cleanup plan before removing those bytes.

## Database migrations

For a new database, `npx prisma migrate deploy` applies the initial schema and all additive storage and note encryption-metadata migrations.

For an existing database with no Prisma migration history, first back it up and verify that its schema matches the committed pre-storage Prisma schema. Only after that verification, mark the initial baseline as applied and deploy the additive migration:

```sh
npx prisma migrate resolve --applied 20261206000000_0_initial
npx prisma migrate deploy
```

Do not mark the baseline as applied if the existing schema differs. The repository cannot verify a production database without its connection and a reviewed schema diff. `prisma/schema.prisma` is authoritative; the older hand-written SQL file is deprecated.

## Vercel deployment

- Set the project’s Node.js version to 24.x (also declared in `package.json`).
- Configure `DATABASE_URL` with the database provider’s pooled URL when available. `PG_POOL_MAX` defaults to 3 per function instance; account for total Vercel function concurrency in the database connection budget.
- Connect a **private** Blob store. Vercel OIDC is preferred; a static `BLOB_READ_WRITE_TOKEN` is supported for local/non-Vercel environments. Set `BLOB_WEBHOOK_PUBLIC_KEY` for verification of signed upload completion callbacks.
- For P2P transfers across restrictive networks, configure a Coturn REST-auth server with `use-auth-secret`, set `TURN_SHARED_SECRET` to its `static-auth-secret`, and list its `turn:`/`turns:` endpoints in server-only `TURN_URLS`. Without a relay, transfers can only use direct STUN connectivity.
- Configure `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_ENFORCE=true`, and allowed Turnstile hostnames. OAuth client values are needed only for the providers enabled in the UI.
- Set a high-entropy `CRON_SECRET`; the daily `/api/cron/cleanup` route requires `Authorization: Bearer $CRON_SECRET`. The Hobby plan allows once-daily cron jobs, and Vercel schedules use UTC.
- Run `npx prisma migrate deploy` after verifying the database baseline and before serving traffic.
- Check `/api/health` after deployment. It verifies database reachability and reports whether Blob credentials and signed-upload callback verification are configured; it does not probe a real Blob read/write.

## Validation

```sh
npx prisma validate
npx prisma generate
npx tsc --noEmit
npm run lint
npm run test
npm run build
```

The unit suite covers browser file encryption/decryption and tamper rejection, upload metadata validation, and download policy. It does not substitute for database integration tests, real Blob tests, Playwright journeys, two-browser WebRTC testing, or load testing. Those require service credentials and/or live browsers.

## Docker and Jenkins

Docker Compose reads runtime secrets from `.env`; the database port is bound to localhost. The container entrypoint runs `prisma migrate deploy`, so existing database baselining must be completed before starting the web container. Configure Jenkins with a Node 24 installation named `node-24-lts`; registry publishing remains opt-in through the Jenkins parameters.
