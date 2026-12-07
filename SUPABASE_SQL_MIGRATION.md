# Database setup and migration status

PostgreSQL may be hosted by Supabase, Vercel Postgres/Neon, or another compatible provider. Prisma is the authoritative schema source. Do not run the historical hand-written `zyphor_schema.sql` file or use the old Supabase SQL setup instructions.

## New database

Set `DATABASE_URL`, then run:

```sh
npx prisma migrate deploy
```

## Existing database without Prisma migration history

1. Take and verify a restorable backup.
2. Compare the existing tables and columns with the initial migration generated from the committed pre-storage Prisma schema.
3. If and only if the database matches that baseline, run:

   ```sh
   npx prisma migrate resolve --applied 20261206000000_0_initial
   npx prisma migrate deploy
   ```

4. If the existing schema differs, stop and prepare a database-specific reconciliation migration. Do not mark the baseline applied and do not use `prisma db push` on production.

No production database was available to compare or migrate during the 6 December audit. The current storage migration creates `file_chunks` in PostgreSQL, keeps existing `files.data` bytes intact, and marks records that relied on external Blob bytes without a retained database copy as unavailable. There is no active Blob copy process. Apply migrations only after reviewing the target database baseline and taking a restorable backup.

## Supabase Auth

`SUPABASE_URL` and `SUPABASE_ANON_KEY` remain for email/password authentication. Supabase Storage is not used for file transfers. File ciphertext is stored in the PostgreSQL database configured by `DATABASE_URL` (Prisma Postgres in the Vercel deployment). Do not put a Supabase service-role key in this repo or in a `NEXT_PUBLIC_` variable.
