# Schema migrations: tasks

**Requirements:** [requirements.md](requirements.md) · **Design:** [design.md](design.md)

**Status:** Approved 17 Dec 2026, in progress. Stop for review after each phase.

## Phase 1: Runner

- [x] **T1 Runner.** `api/src/migrations.ts`: read, check and checksum files; one transaction with the advisory lock; `schema_migrations`; apply pending in name order; `--dry-run`; `pendingMigrations`, `requireMigrated`. `api/src/migrations.test.ts` added to `npm test`.
  *Covers R1.4, R1.5, R2.1–R2.6, R3.5. Done when:* the runner tests in design section 9 pass.
  *Done 17 Dec 2026:* 9 runner tests pass; the whole API suite passes (77 tests). The two-runs test can only show that each file applies once: the embedded database runs one transaction at a time, so the advisory lock itself is exercised only on Postgres (checked on the embedded database earlier, and on Neon in T9). Also allows `SET CONSTRAINTS` and `SET TRANSACTION`, which end with the transaction.
- [x] **T2 `db:new`.** Creates `YYYYMMDD-HHMM-short-name.sql` (UTC) from the template; refuses a bad or repeated short name.
  *Covers R1.1, R1.3.*
  *Done 17 Dec 2026:* its test passes. Tried by hand on a throwaway database: a bad name and a repeated name are refused; a new file is refused until it has a statement; it then applies once, and editing it afterwards stops the next run.

- [x] **T13 Lock timeout.** `SET LOCAL lock_timeout = '10s'` after the advisory lock; a lock timeout becomes the deploy-again message.
  *Covers R2.7. Done when:* its test passes.
  *Done 17 Dec 2026:* the test checks that a migration runs with the 10-second limit and that it is gone after the run. The embedded database has one connection, so nothing can hold a table against it there: the timeout error is simulated, and the real wait is seen only on Postgres.

## Phase 2: Move the schema into migrations

- [x] **T3 Baseline and LPS files.** `20261217-0000-baseline.sql` from `SCHEMA`, leaving out the drop of the old APCRDA tables; `20261217-0001-lps-copy.sql` from `LPS_SCHEMA`. Remove `SCHEMA`, `migrate` in `db.ts`, `LPS_SCHEMA` and `migrateLps`.
  *Covers R4.1–R4.4, R5.3. Done when:* all existing tests pass on databases built only from the migrations, and the old-database test passes.
  *Done 17 Dec 2026:* both files are copied from the old scripts by a script, not by hand. The whole API suite (80 tests) passes on databases built only from the migrations, including the old-`users`-table test, which now also checks that a second run applies nothing. Tried on a copy of the local database first: both applied in under a second, and every row count was unchanged (418 listings, 418 price-history entries, 98,479 LPS plots, 419 pictures).
- [x] **T4 Callers.** `bootstrap.ts` migrates only the embedded database; the importer and the sync migrate the embedded database and use `requireMigrated` with `DATABASE_URL`; tests and `lpsTestCopy.ts` use the runner.
  *Covers R3.3–R3.5. Done when:* `npm run dev` on the existing local database applies both files once and records them, and a sync against a database with a pending file refuses with the message.
  *Done 17 Dec 2026:* `npm run dev` on the local database printed `Applied migrations to the local database: 20261217-0000-baseline.sql, 20261217-0001-lps-copy.sql`; after a restart it applied nothing, and listings and the APCRDA status were served as before. Not checked by hand: the sync and the importer refusing with `DATABASE_URL` set, as there is no local Postgres. `requireMigrated` itself is tested, and the two call sites are one line each.
- [x] **T12 Readable schema.** `npm run db:schema` and the generator (design section 6a); generate and commit `api/src/schema.ts`; the up-to-date test and the generator tests.
  *Covers R8.1–R8.5. Done when:* those tests pass and `schema.ts` shows every table the app uses.
  *Done 17 Dec 2026:* `api/src/schema.ts` lists all 16 tables. The generator test and the up-to-date test pass; the up-to-date test was seen to fail with its message after `schema.ts` was edited by hand. The local database, after its first migration, gives exactly the same file.

## Phase 3: Deploy

- [x] **T5 `deploy` mode and `vercel-build`.** Preview builds skip with the message; production builds use `DATABASE_URL` and fail on any error.
  *Covers R3.1, R3.2. Done when:* its tests pass.
  *Done 17 Dec 2026:* four tests pass: a preview and a build without `VERCEL_ENV` apply nothing and say so without opening the database; production without `DATABASE_URL` fails; production applies both files, logs the host but not the user name or password; a failing migration fails the build and applies nothing. Run by hand: `npm run vercel-build` skips (exit 0), and with `VERCEL_ENV=production` and no address it fails (exit 1).
- [x] **T14 Compare production with `schema.ts`.** `describeSchema` and `compareSchemas` (design section 6a, after T12); deploy mode prints the differences as warnings (design section 5, step 4).
  *Covers R8.6. Done when:* its tests pass.
  *Done 17 Dec 2026:* `compareSchemas` has its own test (missing and extra tables, columns, unique rules and indexes; changed types, nulls, defaults and keys; column order ignored). The deploy test adds `apcrda_cache` and drops `users_phone_uq` after migrating, and the second deploy prints both as warnings and succeeds. Whole API suite: 85 tests pass.
- [ ] **T6 Preview check (needs the user: a push to a preview).**
  - The build log shows the "not applied" message.
  - The API on the preview still works.
  - `tsx` was available at build time.
  - How long the step took. The build machine may be far from the Mumbai database, and the comparison makes about three queries per table.
  - Find out whether promoting a preview to production rebuilds it.
  - If `vercel-build` did not run, switch to `buildCommand` on the `api` service and check again.
  *22 Dec 2026:* the first production deploy (pull request #1) put the new code live without migrating: `/api/health` answers, but `/api/apcrda/status` returns 500, which only happens when `lps_sync` is missing. The build log is not available to the user, so `vercel-build` is taken not to have run. Switched to `"buildCommand": "npm run vercel-build"` on the `api` service. Check without logs: on a preview, `/api/health` still answers; after the next production deploy, `/api/apcrda/status` returns 200 with `"enabled": false` until the first sync.
  *Covers D2, risks in design section 10.*

## Phase 4: Guidance and the APCRDA spec

- [x] **T7 `CLAUDE.md` and README.** `CLAUDE.md` as drafted in design section 7. README: local development (migrations apply on start), deploy steps (production deploys from main only), and the APCRDA first sync after the deploy.
  *Covers R6.1, R6.2.*
  *Done 21 Dec 2026:* `CLAUDE.md` has the database rules in its "Database" section, alongside the product-manager workflow added the same day. The README covers migrations on local start, deploying from `main` (the build migrates), and the first APCRDA sync after the deploy.
- [ ] **T8 Update the APCRDA spec.** Mark R1.13 replaced by this spec (R7.1). Update its design section 3 note on `LPS_SCHEMA` and its deploy steps, so the first sync runs after the deploy.
  *Covers R7.1.*

## Phase 5: Production

- [ ] **T9 First production deploy (with the user).** The build log lists the baseline and `lps-copy` as applied; `schema_migrations` has two rows; the site works; a second deploy reports the database up to date. The comparison lists only `apcrda_cache` and `apcrda_snapshots`, or each other difference has been looked at with the user and, where needed, given a migration.
  *Covers R3.1, R4.2, R8.6.*
- [ ] **T10 Next release: drop the old tables.** Add the migration dropping `apcrda_cache`, `apcrda_snapshots` and `lps_blocks`, once the release from T9 is live.
  *Covers R5.2, R5.3.*
- [ ] **T11 Close the spec.** Every requirement has a passing test or a recorded check; status `Done`.
