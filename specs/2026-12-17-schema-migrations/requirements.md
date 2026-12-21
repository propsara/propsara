# Schema migrations: requirements

**Status:** Approved 17 Dec 2026, in progress
**Date:** 17 Dec 2026
**Design:** [design.md](design.md) · **Tasks:** [tasks.md](tasks.md)

## Context

Today the database schema is one script, `SCHEMA` in `api/src/db.ts` (about 160 lines), plus `LPS_SCHEMA` in `api/src/lpsStore.ts`. `migrate()` runs both on every cold start of the API (`api/src/bootstrap.ts`). The script is written to be safe to repeat: `CREATE TABLE IF NOT EXISTS`, 25 `ADD COLUMN IF NOT EXISTS`, two `DO` blocks, two data backfills and three `DROP TABLE IF EXISTS`.

Problems:

- **No record.** Every change is an edit to the one script, so there is no record of what changed when, and backfills and drops run on every cold start forever.
- **Locks on every start.** `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` takes an exclusive lock on the table even when there is nothing to add, and the script does it about 25 times on every cold start, against live tables.
- **The wrong deployment changes the schema.** Changes are applied by whichever deployment starts first, including previews. A drop meant for the new code runs while the old code is still live: the APCRDA branch drops `apcrda_cache` and `apcrda_snapshots`, which the live version uses.
- **Slower cold starts.** The whole script runs before the first request is served.
- **Some changes can't be written that way.** Renames and data moves can't be made safe to repeat.
- **Business users have no database address.** They will make changes through Claude Code desktop, without the production database address. Any approach that needs someone to run a command against production doesn't work for them.

## Goals

- Each schema change is its own SQL file, applied once, in order, and recorded.
- Production applies them as part of the deploy, using Vercel's own database address, so no person needs it.
- A failed change stops the deploy and leaves the database and the live site as they were.
- Locally, everything is automatic with the embedded database.
- The rules are written where Claude Code reads them, so changes made by business users follow them.

## Non-goals

- Applying migrations to preview deployments (decided by the user, 17 Dec 2026).
- Undo ("down") migrations. To undo a change, write a new migration.
- Adopting a migration library (D4).
- A database branch per preview deployment.
- Changing how the admin account and sample data are seeded.
- Typed query rows from the schema object (R8). Possible later; not part of this spec.

## Requirements

### R1 Migration files

- **R1.1** Each schema change shall be a plain SQL file in `api/migrations/`, named `YYYYMMDD-HHMM-short-name.sql` (UTC time it was created; the short name uses lowercase letters, digits and dashes).
- **R1.2** A file shall not be changed or deleted once production has applied it. Every later change, including a fix to an earlier migration, is a new file. A file that failed in production, and so was not applied there, may be fixed in place.
- **R1.3** `npm run db:new -- <short-name>` shall create a correctly named file from a template that states the rules.
- **R1.4** Before applying anything, the runner shall refuse a file with a badly formed name, one using a statement Postgres cannot run inside a transaction (`CONCURRENTLY`, `VACUUM`), one with a plain `SET` or `RESET` (use `SET LOCAL`, which ends with the transaction), or one with no statements (a template never filled in, which could not be filled in later once applied), naming the file.
- **R1.5** Migrations shall be SQL run inside the database. No row data passes through the machine running them, so data stays in the database's region (APCRDA spec R9.1).

### R2 Applying migrations

- **R2.1** The runner shall apply the files not yet recorded, in name order. That includes a file older than the newest recorded one, for when two branches are merged in either order.
- **R2.2** All files of one run shall be applied in a single transaction, and each recorded in `schema_migrations` with its name, a checksum of its content and the time. If any file fails, nothing from that run is applied or recorded, and the error names the file.
- **R2.3** Two runs at the same moment (two deploys) shall not apply a file twice: the second waits, then finds nothing to do. This shall work through Neon's pooled connection.
- **R2.4** The runner shall stop, applying nothing, if a recorded file's content has changed or the file is missing, naming it.
- **R2.5** Checksums shall ignore line endings, so a Windows checkout does not look like a change.
- **R2.6** `npm run db:migrate` shall apply pending files to the database in `DATABASE_URL`, or to the local embedded database when that is empty. `-- --dry-run` lists them without applying.
- **R2.7** Once a run holds its own lock, it shall wait at most 10 seconds for any other lock, such as a table that a live request is using. Past that it fails, applying nothing, with a message saying so and to deploy again. A migration file may raise the limit for itself with `SET LOCAL lock_timeout`.

### R3 Where migrations run

- **R3.1** **Production.** The Vercel build of the API shall apply pending migrations before the new deployment goes live, using the project's own database address. A failure shall fail the deploy, and the live deployment stays.
- **R3.2** **Previews.** Preview builds shall not apply migrations, and shall say so in the build log.
- **R3.3** **Startup.** The deployed API shall not change the schema when it starts.
- **R3.4** **Locally.** With the local embedded database, the dev server, the tests, the importer and the sync shall apply pending migrations automatically.
- **R3.5** **Scripts against a real database.** With `DATABASE_URL` set, the sync and the importer shall refuse to run while migrations are pending, and say to deploy first.
- **R3.6** Nobody shall need the production database address to make or ship a schema change.

### R4 Starting point

- **R4.1** The first migration (the baseline) shall create today's tables, columns and indexes from the current script, so a new database gets the full schema from the migrations alone.
- **R4.2** The baseline shall run safely on an existing database created by the old script, whether production or a developer's local copy. It adds anything missing, changes nothing else, and is then recorded.
- **R4.3** The LPS copy tables (`LPS_SCHEMA`) shall be the second migration.
- **R4.4** `SCHEMA`, `LPS_SCHEMA`, `migrateLps` and the schema step at startup shall be removed.

### R5 Releases stay safe

- **R5.1** A migration shipped with code shall only add, in ways the old code tolerates: new tables, new columns that allow nulls or have a default, new indexes, and data backfills. The version live during the deploy, and any earlier version reached through Vercel's instant rollback, must keep working on the new schema.
- **R5.2** Removing or renaming a table or column shall take two releases: first code that no longer uses it, then, once that is live, a migration that drops it.
- **R5.3** The drop of the old APCRDA tables (`apcrda_cache`, `apcrda_snapshots`) and of `lps_blocks` shall move out of the baseline, into a migration shipped in the release after the first one with migrations.

### R6 Guidance

- **R6.1** A `CLAUDE.md` at the repository root shall state the rules (R1, R5) and the commands, so Claude Code follows them for whoever is making a change.
- **R6.2** The README's development and deploy steps shall describe the new flow.

### R7 Effect on the APCRDA local copy spec

- **R7.1** APCRDA spec R1.13 (the sync can create its tables before the new code is deployed) shall be replaced: the deploy creates the tables, and the first sync runs after the deploy. Until a copy exists the APCRDA features stay hidden (APCRDA R6.2), so this order is safe.

### R8 Readable schema

- **R8.1** `api/src/schema.ts` shall hold the current schema as a TypeScript object. For each table it shows the columns in order (type, whether it allows nulls, default, primary key, and any reference to another table with what happens on delete), unique constraints and indexes.
- **R8.2** It shall be generated by `npm run db:schema` from a fresh database built only from `api/migrations`, never edited by hand, and say so at the top. `schema_migrations` is left out.
- **R8.3** A test shall fail if the committed file differs from what the migrations produce, and say to run `npm run db:schema`.
- **R8.4** Columns created as `SERIAL` shall show as `serial`, not as their sequence default.
- **R8.5** The output shall be stable: tables in alphabetical order, columns in table order, so the file changes only when the schema does.
- **R8.6** After applying migrations, every production build shall compare production's tables, columns, constraints and indexes with `schema.ts` and print each difference in the build log. Differences are warnings and do not fail the build. The comparison reads only table definitions, never rows, so nobody needs the production address to see them.

## Decisions

| # | Decision | Why |
| --- | --- | --- |
| D1 | Versioned SQL files, each applied once and recorded, instead of one repeatable script run at every start | The user, 17 Dec 2026: re-running the creates is not the right approach. See Context. |
| D2 | Production migrations run in the Vercel production build | Business users will not have the database address (the user, 17 Dec). Neon recommends running migrations in the Vercel build. Vercel's documented custom build step for a Node function is a `vercel-build` script in the function's `package.json`, and `VERCEL_ENV` is available during the build (docs checked 17 Dec). Whether `vercel-build` runs for a service in services mode is checked in T6. |
| D3 | Preview builds do not migrate | The user, 17 Dec: "do not worry about previews". |
| D4 | A small runner of our own, about 100 lines, rather than a library | The need is small: ordered SQL files, a record, a checksum and a lock. The runner must also apply a baseline that is safe to run on the existing production database (D6) and take a lock that works through Neon's pooler (D5). *(Corrected 17 Dec 2026: the first draft said migration libraries need a Postgres driver. Drizzle Kit does support PGlite (Drizzle docs, checked 17 Dec); see open question 4.)* |
| D5 | One transaction per run, guarded by a transaction-level advisory lock | Neon's pooler runs PgBouncer in transaction mode, which does not support session-level advisory locks; Neon's docs warn that concurrent runs could then apply a migration twice. A transaction-level lock (`pg_advisory_xact_lock`) is released at commit, so it holds for the whole run on whatever connection runs it. So the runner can use the same pooled `DATABASE_URL` as the app (open question 1). Checked 17 Dec that the embedded database supports the lock. |
| D6 | The baseline runs on an existing database rather than being recorded without running | The first proposal (17 Dec) recorded it unrun on an existing database. Running it needs no detection, and it fills any gap between production and the script, since nobody can see production's exact schema. It is safe because the script was written to be repeated. |
| D7 | Add first, remove in a later release | Keeps the live version and Vercel's instant rollback working while and after a deploy (R5). |
| D8 | The readable schema is a TypeScript object generated from the migrations | The user, 17 Dec 2026 (open question 4). Migrations stay the only thing anyone writes, the object cannot drift because a test checks it, and no extra tool is needed. As a TypeScript object it could later give typed rows. |
| D9 | A run waits at most 10 seconds for a table | The user, 17 Dec 2026. `ALTER TABLE` takes an exclusive lock even when `IF NOT EXISTS` makes it change nothing, and the run's transaction keeps it until commit. Waiting behind a live query would make new requests queue behind the migration; failing the build instead leaves the live site as it was. |
| D10 | Differences between production and `schema.ts` are reported, not fatal | The user, 17 Dec 2026. The baseline only adds what is missing, so production may differ in ways it cannot see: a type changed by hand, or the unique phone index, which the old script skips without an error if duplicate numbers existed. The first deploy will also list the old APCRDA tables, which are expected until the next release. Each real difference needs a person to decide on a migration. |

## Open questions

1. **`DATABASE_URL_UNPOOLED`.** Add Neon's direct address to Vercel for migrations? *Answered 17 Dec 2026: no.* Neon recommends the direct address for migrations because migration tools usually rely on session features its pooler does not keep (session-level advisory locks, `SET`). This runner does not: its lock is transaction-level (D5). Neon's pooler settings set no time limit on a running transaction; `query_wait_timeout` (120 s) only limits how long a query waits for a free connection (Neon docs, checked 17 Dec). The one remaining risk is a migration with a plain `SET`, which through the pooler would stay on a connection that the app then reuses; the runner refuses it and asks for `SET LOCAL` (R1.4). So the runner uses `DATABASE_URL`, like the app; the user agreed.
2. **Ship with the APCRDA work?** *Answered 17 Dec 2026: yes.* Same branch and same release as the APCRDA work, before its deploy (APCRDA T22, T23). The first deploy creates the LPS tables and the first sync runs after it (design section 8).
3. **Spec-first rule in `CLAUDE.md`?** Should `CLAUDE.md` also say that changes start with a spec in `specs/` (as `specs/README.md` describes), so business users' changes follow the same workflow? Proposal: yes, a short pointer. *Answered 21 Dec 2026:* yes, for developers. `CLAUDE.md` now has a "Working with a developer" section with the spec rule. For product managers, Claude writes the spec itself and puts it in the pull request (the product-manager workflow in `CLAUDE.md`).
4. **A readable view of the current schema.** *Answered 17 Dec 2026:* a TypeScript object generated from the migrations (R8, D8). Also considered:
   - **Drizzle Kit writing the migrations from a schema object.** It supports PGlite, and its version 1 can run without prompts when given rename hints. Not chosen: it adds a tool, its first migration would not be safe on the existing production database (D6), and its SQL would still need checking against R5.
   - **An object kept by hand next to the migrations.** It would drift from the database unless a test compared them.
