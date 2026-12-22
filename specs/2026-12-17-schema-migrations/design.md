# Schema migrations: design

**Status:** Approved 17 Dec 2026, in progress
**Requirements:** [requirements.md](requirements.md) · **Tasks:** [tasks.md](tasks.md)

## 1. Overview

```
 Making a change (anyone, Claude Code)           Production deploy (Vercel)
 ─────────────────────────────────────           ──────────────────────────────────────────
 npm run db:new -- add-plot-notes                 merge to main
   → api/migrations/20261220-0930-add-plot-notes.sql      │
 write the SQL and the code that uses it          Vercel builds the API service
 npm test        (fresh embedded database,          vercel-build: VERCEL_ENV = production?
                  every migration applied)            no  → "migrations not applied", carry on
 npm run dev     (local embedded database,            yes → apply pending migrations to Neon
                  pending ones applied at start)            in one transaction
 open a pull request                                        fails → build fails, live site unchanged
                                                     new deployment goes live
```

Nobody outside Vercel needs the production database address (R3.6).

## 2. Files

- **Folder:** `api/migrations/`.
- **Names:** `YYYYMMDD-HHMM-short-name.sql`, checked against `^\d{8}-\d{4}-[a-z0-9]+(-[a-z0-9]+)*\.sql$`. Files sort by name, which is time order.
- **First two files** (R4):
  - `20261217-0000-baseline.sql`: today's `SCHEMA` from `db.ts`, unchanged, except that the line dropping `apcrda_cache`, `apcrda_snapshots` and `lps_blocks` is left out (R5.3). It keeps every `IF NOT EXISTS`, the `DO` blocks and the two backfills, so it runs safely on a new database and on one the old script built (R4.2, D6).
    - The backfills are safe to run once more: `approved_at` only fills nulls, and price history only adds a first entry for listings with none.
    - `DROP TABLE IF EXISTS favorites` stays: production dropped it long ago, and no code uses it.
  - `20261217-0001-lps-copy.sql`: today's `LPS_SCHEMA`, unchanged.
- **Template** written by `npm run db:new` (R1.3):

```sql
-- <short-name>
-- Created <date> UTC.
--
-- Rules (CLAUDE.md, spec 2026-12-17-schema-migrations):
-- * Never change this file once production has applied it. Add a new file instead.
-- * In the same release as the code that uses it, only add: tables, columns that allow nulls or have a
--   default, indexes, backfills the old code tolerates.
-- * To remove or rename something, first ship code that no longer uses it, then drop it in a later release.
-- * Everything runs inside one transaction: no CREATE INDEX CONCURRENTLY, no VACUUM. Use SET LOCAL, never SET.
-- * SQL only: work on data inside the database, never by reading rows out.

```

## 3. The runner (`api/src/migrations.ts`)

Exports:

- `migrate(db, opts?)` applies pending files. Options: `dir` (tests use their own folder), `dryRun`, `embedded` (adds the local hint to messages). Returns `{ applied, pending, alreadyApplied }`; `pending` is filled only by a dry run.
- `readMigrations(dir?)` reads and checks the files without touching the database; `newMigration(name)` is `db:new`.
- `pendingMigrations(db)` returns the names not yet applied, after the same checks.
- `requireMigrated(db)` throws a `MigrationError` listing pending files (R3.5).
- `MIGRATIONS_DIR` is `new URL("../migrations/", import.meta.url)`.

`migrate`, step by step:

1. **Read the files.**
   - List `*.sql` in the folder and sort by name.
   - Refuse a badly formed name (R1.4).
   - Read each file and normalise line endings to `\n` (R2.5).
   - Checksum is SHA-256 of the result, in hex.
   - Refuse a file containing `CONCURRENTLY`, a `VACUUM` statement, a `RESET`, a `SET` other than `SET LOCAL`, `SET CONSTRAINTS` or `SET TRANSACTION` (those three end with the transaction), or no statements at all, ignoring `--` and `/* */` comments (R1.4). `SET` is checked only at the start of a statement, so `UPDATE ... SET` and `ALTER ... SET DEFAULT` are fine.
   - Nothing has touched the database yet.
2. **Open one transaction** with `db.transaction()` (R2.2).
3. **Lock.** `SELECT pg_advisory_xact_lock(7262172001)`, a fixed key meaning "PropSara migrations". A second run waits here until the first commits (R2.3, D5).
   - Then `SET LOCAL lock_timeout = '10s'` (R2.7, D9). It comes after the advisory lock, so a second deploy still waits for the first however long it takes.
   - A file that waits longer for a table fails with SQLSTATE `55P03`, rethrown as `Migration <name> waited more than 10 seconds for a table that a live request was using. Nothing was applied. Deploy again.`
4. **Record table.** Create it if missing:

   ```sql
   CREATE TABLE IF NOT EXISTS schema_migrations (
     name TEXT PRIMARY KEY,
     checksum TEXT NOT NULL,
     applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   ```
5. **Check what was applied before (R2.4).** For each recorded row:
   - if the file is missing, stop: `<name> was applied to this database but is no longer in api/migrations.`
   - if its checksum differs, stop: `<name> has changed since it was applied. Put it back as it was and add a new migration instead.`
   - Locally (the embedded database), a missing file does not stop the run: it is returned in `missing`, and `npm run dev` and `db:migrate` print `Note: your local database has migrations from another branch: <names>. That is fine: they only add to the database.` (R2.4, revised 21 Dec 2026). A changed file still stops it, with: `If you do not need the data in your local database, delete api/.data/pglite to start it again.` Product managers send that to a developer (`CLAUDE.md`).
6. **Apply** every file not recorded, in name order, including ones older than the newest recorded (R2.1).
   - Each file runs with `tx.exec(sql)` and is then recorded with its checksum.
   - An error is rethrown as `Migration <name> failed: <message>`, and the whole transaction rolls back (R2.2).
7. **Commit**, which also releases the lock.

`--dry-run` does steps 1 and 5 without the lock and without creating the record table (it checks with `to_regclass`), then lists the pending files (R2.6).

The runner gets its database from `openDb`, with the same `DATABASE_URL` as the app (D5, open question 1).

## 4. Commands (`api/package.json`)

| Script | Does |
| --- | --- |
| `db:migrate` | `tsx src/migrations.ts migrate [--dry-run]`: apply pending files to `DATABASE_URL`, or to the local embedded database (R2.6) |
| `db:new` | `tsx src/migrations.ts new <short-name>`: create the file from the template; refuses a bad or repeated short name (R1.3) |
| `vercel-build` | `tsx src/migrations.ts deploy`: see section 5 |
| `db:schema` | `tsx src/migrations.ts schema`: rewrite `api/src/schema.ts` from a fresh database (section 6a) |

## 5. Vercel

**Hook.** The `api` service in `vercel.json` sets `"buildCommand": "npm run vercel-build"`, which runs the `vercel-build` script in `api/package.json`. Vercel's services docs say build settings belong inside the service.
- *Changed 22 Dec 2026.* The first plan relied on Vercel running a `vercel-build` script by itself (Vercel docs, "Advanced Node.js configuration", checked 17 Dec). The first production deploy (merge of pull request #1) showed it does not for an Express service in services mode: the new code went live, but `/api/apcrda/status` failed because `lps_sync` did not exist. The build log was not available, so this is inferred from the live site (see T6).
- T6 confirms that `tsx` (a devDependency) is installed at build time, and that the API is still bundled and served afterwards.

A failing build command aborts the build, so a failed migration leaves the previous deployment live.

`deploy` is the exported function `deploy({ env, log, open, dir })` in `migrations.ts`, so tests can run it on an embedded database.

**`deploy` mode** (R3.1, R3.2):
1. If `VERCEL_ENV` is not `production`, print `Not a production build (VERCEL_ENV=preview): database migrations are not applied.` and exit 0. Vercel sets `VERCEL_ENV` on its own builds only, so a local `npm run vercel-build` or `vercel build` shows `VERCEL_ENV=not set` and also skips.
2. Take `DATABASE_URL`. If it is not set, fail the build: `DATABASE_URL is not set for this production build.`
3. Print the database host, never the credentials, then each file applied, or `Database is up to date (N migrations).`
4. **Compare with `schema.ts`** (R8.6, D10). Read production's catalogue with the same code as `db:schema` (section 6a) and compare it with the `schema` object in `schema.ts`. Print `Production matches schema.ts.`, or `Production differs from schema.ts (warning, the build continues):` and one line per difference, for example:
   - `table apcrda_cache: in production, not in schema.ts`
   - `index users_phone_uq: in schema.ts, missing in production`
   - `column plots.size_sq_yd: integer in schema.ts, bigint in production`

   If the comparison itself fails, that is printed as a warning too. It never fails the build.
5. Any error in steps 2 and 3 exits with code 1. Vercel fails the build, and the deployment never goes live, so the live one stays.

**Rollback.** Vercel's instant rollback puts the previous code live without touching the database. R5.1 keeps that code working on the newer schema.

## 6. Changes to existing code

| File | Change |
| --- | --- |
| `api/src/db.ts` | Remove `SCHEMA` and `migrate`. `Db`, `Tx` and `openDb` stay. |
| `api/src/lpsStore.ts` | Remove `LPS_SCHEMA`, `migrateLps` and the R1.13 comment, and `COPY_TABLES`, unused since the sync stopped swapping tables (APCRDA spec D11). |
| `api/src/bootstrap.ts` | `migrate(db)` only when there is no `DATABASE_URL` (embedded database). The deployed API no longer touches the schema (R3.3), which also makes cold starts faster. `seed()` is unchanged. |
| `api/src/importPlots.ts` | Embedded database: `migrate(db)`. With `DATABASE_URL`: `requireMigrated(db)` (R3.5). |
| `api/src/lpsSync.ts` | The same, in place of `migrateLps`. |
| `api/src/lpsTestCopy.ts`, the test files | Import `migrate` from `migrations.ts`. `insertCopy` runs `migrate`, so a fresh test database gets the tables; the sync tests migrate their databases first, since `syncLps` no longer creates tables (its command does, through `migrate` or `requireMigrated`). |
| `api/src/schemaDescribe.ts` (new) | The readable schema generator (section 6a). |
| `api/src/api.test.ts` | The test that rebuilds an old `users` table and migrates twice stays. It now checks the baseline on an old database (R4.2) and that the second run applies nothing. |

`requireMigrated` message: `This database is missing these migrations: <names>. Deploy the code first: production builds apply them. (Or run npm run db:migrate.)`

## 6a. Readable schema (`api/src/schema.ts`, R8)

The generator is in `api/src/schemaDescribe.ts`; `npm run db:schema` runs it through `migrations.ts`.

`npm run db:schema`:
1. Opens a fresh in-memory embedded database and applies every file in `api/migrations` (R8.2). It never reads a developer's local database, which may hold leftovers from other branches.
2. Reads the catalogue for every table in `public` except `schema_migrations`:
   - columns: `pg_attribute` with `format_type` and `pg_get_expr` for defaults;
   - constraints: `pg_constraint` for primary keys, unique constraints and foreign keys, including the `ON DELETE` action. A key or reference over one column is shown on the column; a primary key over several columns as `primaryKey` on the table; checks, references over several columns and exclusions by name under `constraints`, as Postgres writes them;
   - indexes: `pg_index` with `pg_get_indexdef`, leaving out those that back a primary key or unique constraint.
   - identity and generated columns are marked as such.
3. Writes the file, which ends `} as const satisfies SchemaInfo;` so `tsc` checks its shape: tables alphabetically, columns in table order (R8.5). An `integer` column whose default is its own sequence (`nextval('<table>_<column>_seq'::regclass)`) is written as type `serial` with no default (R8.4).

Example of the output (abridged):

```ts
// Generated by `npm run db:schema` from api/migrations. Do not edit: add a migration, then run it again.
// spec 2026-12-17-schema-migrations, R8.

export const schema = {
  plots: {
    columns: {
      id: { type: "serial", primaryKey: true },
      owner_id: { type: "integer", nullable: true, references: "users.id", onDelete: "set null" },
      plot_code: { type: "text", default: "''::text" },
      title: { type: "text" },
      lat: { type: "double precision", nullable: true },
      docs: { type: "jsonb", default: "'{}'::jsonb" },
      created_at: { type: "timestamp with time zone", default: "now()" },
    },
    indexes: {
      plots_status_idx: "(status, created_at DESC)",
    },
  },
  // ...
} as const;
```

- `nullable: true` is written only when a column allows nulls, and `default` only when there is one, so the common case stays short.
- Unique constraints are written as `unique: [["col"], ...]`.
- An index shows its columns, plus `UNIQUE` and its `WHERE` condition when present, taken from `pg_indexes.indexdef`.

The generator is three functions, so deploy mode can reuse it (R8.6):
- `describeSchema(db)` reads the catalogue into the object;
- `renderSchema(schema)` turns the object into the file's text;
- `compareSchemas(expected, actual)` returns one line per difference: a table, column, constraint or index on one side only, or a column whose type, nullability, default or reference differs.

Production runs Neon's Postgres, and the file is generated on the embedded database. If a version writes a type or default differently, it shows on the first deploy as a difference; if it is only formatting, the generator is changed to write both the same way.

The check (R8.3) is a test in `schemaDescribe.test.ts`: generate into a string and compare with the committed file. On a difference it fails with `api/src/schema.ts is out of date. Run: cd api && npm run db:schema`.

## 7. `CLAUDE.md` (R6.1)

A short file at the repository root, with no secrets. Draft:

```markdown
# PropSara

## Changing the database
- Never edit `api/src/db.ts` or old migrations to change tables. Run `cd api && npm run db:new -- <short-name>`
  and write the change in the new file in `api/migrations/`.
- Never change or delete a migration that production has applied (anything merged to main and deployed).
- In the same release as the code that uses it, only add: new tables, columns that allow nulls or have a
  default, indexes, backfills the old code tolerates. Removing or renaming takes two releases: first ship code
  that no longer uses it, then drop it in a later migration.
- No CREATE INDEX CONCURRENTLY or VACUUM, and SET LOCAL rather than SET. SQL only; never read rows out to change them.
- After adding or changing a migration, run `npm run db:schema` and commit the updated `api/src/schema.ts`. Read that
  file for the current tables; never edit it by hand.
- Check with `npm test` (every migration on a fresh database, and `schema.ts` up to date) and `npm run dev`
  (applied to your local database).
- Production applies migrations when Vercel builds main. You never need the production database address.
  Deploy production only from main, never by promoting a preview.
- If a production deploy fails on a migration, nothing was applied: fix that file in place, and delete
  `api/.data/pglite` if your local database already applied the broken version.
```

If open question 3 is answered yes, it also gets a "Changes start with a spec" section pointing to `specs/README.md`.

## 8. Rollout

Assuming open question 2 is answered yes (shipped with the APCRDA work):

1. **Build.** The first production build applies the baseline: production already has these tables and columns, so nothing changes apart from any gap being filled. It then applies `lps-copy`, which creates the LPS tables, and records both. The comparison (R8.6) is expected to list `apcrda_cache` and `apcrda_snapshots` as in production only; any other difference is looked at with the user (T9).
2. **Live.** The new deployment goes live, with the APCRDA features hidden because there is no copy yet. The old tables `apcrda_cache` and `apcrda_snapshots` are still there, so the previous deployment keeps working if rolled back.
3. **First sync** (APCRDA T23), after the deploy.
4. **Next release:** add `<date>-drop-old-apcrda-tables.sql`, which drops `apcrda_cache`, `apcrda_snapshots` and `lps_blocks` (R5.3).

## 9. Testing

`api/src/migrations.test.ts`, added to `npm test`, on fresh embedded databases with a temporary migrations folder:

| Test | Checks |
| --- | --- |
| applies all files in order and records them; a second run applies nothing | R2.1, R2.2 |
| a file older than the newest recorded is applied | R2.1 |
| a failing file rolls back the whole run, names the file, records nothing | R2.2 |
| a changed or missing recorded file stops the run, applying nothing; on the embedded database a missing one is returned in `missing` and the run goes on | R2.4 |
| CRLF and LF versions of a file have the same checksum | R2.5 |
| bad names, `CONCURRENTLY`, `VACUUM` and a plain `SET` or `RESET` are refused before anything runs; `SET LOCAL` is allowed | R1.4 |
| `--dry-run` lists pending files and creates nothing | R2.6 |
| `deploy` mode: preview skips with the message; production without an address fails | R3.1, R3.2 |
| `db:new` makes a well-named file from the template and refuses a repeat | R1.3 |
| `requireMigrated` lists pending files | R3.5 |
| a migration runs with `lock_timeout` set to 10s; a lock timeout in a file becomes the deploy-again message, and nothing is applied | R2.7 |
| `compareSchemas`: identical schemas give no lines; a missing index, an extra table, a missing column and a changed type each give their line; deploy mode on a database with an index dropped after migrating prints it and still succeeds | R8.6 |
| the committed `schema.ts` matches what the migrations produce (in `schemaDescribe.test.ts`) | R8.2, R8.3 |
| the generator: a `SERIAL` column shows as `serial`; nullability, defaults, references with `ON DELETE`, unique constraints and partial indexes come out as in the example; two runs give the same text | R8.1, R8.4, R8.5 |
| the real `api/migrations` on a fresh database give the tables the app needs (all existing tests pass on it) | R4.1 |
| the baseline on a database built by the old script keeps its data, and old accounts stay verified | R4.2 |

Two runs at once (R2.3) can't be tested on the embedded database, which is a single connection. It is covered by the lock (D5) and checked by reading the code. T9's production deploy log is the first real run.

## 10. Risks

- **`vercel-build` does not run for a service in services mode.** It did not on the first production deploy; the service's `buildCommand` now runs it (section 5).
- **Promoting a preview to production** may reuse the preview's build, which applied no migrations. Mitigation: production deploys only from main, which `CLAUDE.md` says. To confirm in T6 whether Vercel rebuilds on promotion.
- **A slow migration holds locks** on live tables during the build. A run waits at most 10 seconds for a table (R2.7), so a busy table fails the build rather than stalling the site, and the deploy is tried again. Once it has a lock, it keeps it until commit, so keep migrations small. Adding a column with a default is instant in Postgres 11 and later; large backfills go in batches over several releases.
- **Pooler.** Neon's pooler sets no time limit on a running transaction; a run waiting for the lock waits inside Postgres, not in the pooler's queue. A plain `SET` in a migration would stay on a pooled connection the app reuses, so the runner refuses it (R1.4).
- **Someone edits an applied file anyway.** The next production build fails with a clear message (R2.4), and the live site is unaffected.
