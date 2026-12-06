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

No production database was available to compare or migrate during this audit. The migration leaves `files.data` intact; the Blob copy script updates provider metadata only after uploading and checking an object. It intentionally does not purge original bytes.

## Supabase Auth

`SUPABASE_URL` and `SUPABASE_ANON_KEY` remain for email/password authentication. Supabase Storage is no longer the active file provider. Do not put a Supabase service-role key in this repo or in a `NEXT_PUBLIC_` variable.