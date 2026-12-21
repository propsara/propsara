/**
 * Versioned schema migrations (spec 2026-12-17-schema-migrations).
 *
 * Each change to the database is a SQL file in api/migrations, named YYYYMMDD-HHMM-short-name.sql. A run applies the
 * files not yet recorded in schema_migrations, in name order, all in one transaction, under a transaction-level
 * advisory lock so two deploys cannot apply a file twice, even through Neon's pooler (D5).
 *
 *   npm run db:migrate [-- --dry-run]    apply pending files to DATABASE_URL, or to the local embedded database
 *   npm run db:new -- <short-name>       start a new migration file from the template
 *   npm run db:schema                    rewrite api/src/schema.ts, the readable schema (schemaDescribe.ts)
 *   npm run vercel-build                 Vercel's build step: migrate production, skip everything else (deploy below)
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db, Tx } from "./db.js";

export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));
const FILE_NAME = /^\d{8}-\d{4}-[a-z0-9]+(-[a-z0-9]+)*\.sql$/;
const SHORT_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** A fixed advisory lock key meaning "PropSara migrations". */
const LOCK_KEY = 7262172001;
/** How long a run waits for a table a live request is using (R2.7, D9). */
const LOCK_TIMEOUT = "10s";
// Starting again loses the local listings and APCRDA copy, so the hint says so.
const LOCAL_RESET = "If you do not need the data in your local database, delete api/.data/pglite to start it again.";

export class MigrationError extends Error { override name = "MigrationError"; }

export interface MigrationFile { name: string; sql: string; checksum: string }

export interface MigrateOptions {
  /** The migrations folder (tests use their own). */
  dir?: string;
  /** List what is pending without applying anything or creating the record table (R2.6). */
  dryRun?: boolean;
  /**
   * The local embedded database: a recorded file that is missing is reported in `missing` instead of stopping the run,
   * since it belongs to another branch; error messages say how to start again.
   */
  embedded?: boolean;
}

export interface MigrateResult {
  applied: string[];
  pending: string[];
  alreadyApplied: number;
  /** Embedded database only: applied here, but not in this branch's folder. */
  missing: string[];
}

// Statements Postgres cannot run inside a transaction, and session settings that would stay on a pooled connection
// the app reuses afterwards (R1.4). Checked at the start of a statement, with comments removed.
const REFUSED: [RegExp, string][] = [
  [/\bCONCURRENTLY\b/i, "CONCURRENTLY cannot run inside a transaction, and every migration runs in one"],
  [/(^|;)\s*VACUUM\b/i, "VACUUM cannot run inside a transaction, and every migration runs in one"],
  // SET LOCAL, SET CONSTRAINTS and SET TRANSACTION end with the transaction, so they are allowed.
  [/(^|;)\s*SET\s+(?!(LOCAL|CONSTRAINTS|TRANSACTION)\b)/i, "a plain SET would stay on a pooled connection that the app then reuses; use SET LOCAL"],
  [/(^|;)\s*RESET\b/i, "RESET changes the session, which a pooled connection shares with the app; use SET LOCAL instead"],
];

const withoutComments = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, "");

/** Reads, checks and checksums every migration file, in name order. Nothing touches the database (R1.4, R2.5). */
export function readMigrations(dir = MIGRATIONS_DIR): MigrationFile[] {
  if (!existsSync(dir)) return [];
  const names = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const files: MigrationFile[] = [];
  for (const name of names) {
    if (!FILE_NAME.test(name)) {
      throw new MigrationError(`${name}: migration files are named YYYYMMDD-HHMM-short-name.sql. Create one with: npm run db:new -- <short-name>`);
    }
    // Line endings do not count, so a Windows checkout is not a change (R2.5).
    const sql = readFileSync(join(dir, name), "utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    const code = withoutComments(sql);
    if (!code.replace(/[\s;]/g, "")) throw new MigrationError(`${name} has no statements. Write the change in it, or delete it.`);
    for (const [pattern, why] of REFUSED) if (pattern.test(code)) throw new MigrationError(`${name}: ${why}.`);
    files.push({ name, sql, checksum: createHash("sha256").update(sql).digest("hex") });
  }
  return files;
}

/**
 * Stops if a recorded file has changed or is missing (R2.4). On the local embedded database a missing file is returned
 * instead: it is another branch's migration, and since migrations only add, this branch's code still works.
 */
function checkApplied(applied: { name: string; checksum: string }[], files: MigrationFile[], embedded?: boolean): string[] {
  const byName = new Map(files.map((f) => [f.name, f]));
  const hint = embedded ? ` ${LOCAL_RESET}` : "";
  const missing: string[] = [];
  for (const a of applied) {
    const f = byName.get(a.name);
    if (!f && embedded) { missing.push(a.name); continue; }
    if (!f) throw new MigrationError(`${a.name} was applied to this database but is no longer in api/migrations. Put it back.`);
    if (f.checksum !== a.checksum) {
      throw new MigrationError(`${a.name} has changed since it was applied. Put it back as it was and add a new migration instead.${hint}`);
    }
  }
  return missing;
}

const RECORD_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
)`;

async function recorded(q: Tx): Promise<{ name: string; checksum: string }[]> {
  const exists = (await q.query<{ t: string | null }>("SELECT to_regclass('schema_migrations')::text AS t")).rows[0].t;
  return exists ? (await q.query<{ name: string; checksum: string }>("SELECT name, checksum FROM schema_migrations ORDER BY name")).rows : [];
}

/**
 * Applies the pending migrations, in name order, in one transaction (R2.1, R2.2). A second run at the same moment waits
 * for the lock, then finds nothing to do (R2.3). If any file fails, nothing from this run is applied or recorded.
 */
export async function migrate(db: Db, opts: MigrateOptions = {}): Promise<MigrateResult> {
  const files = readMigrations(opts.dir);
  if (opts.dryRun) {
    const applied = await recorded(db);
    const missing = checkApplied(applied, files, opts.embedded);
    const done = new Set(applied.map((a) => a.name));
    return { applied: [], pending: files.filter((f) => !done.has(f.name)).map((f) => f.name), alreadyApplied: applied.length, missing };
  }
  return db.transaction(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(${LOCK_KEY})`);
    // After the advisory lock, so a second deploy still waits for the first however long it takes. Ends with the transaction.
    await tx.exec(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`);
    await tx.exec(RECORD_TABLE);
    const applied = (await tx.query<{ name: string; checksum: string }>("SELECT name, checksum FROM schema_migrations ORDER BY name")).rows;
    const missing = checkApplied(applied, files, opts.embedded);
    const done = new Set(applied.map((a) => a.name));
    const pending = files.filter((f) => !done.has(f.name));
    for (const f of pending) {
      try { await tx.exec(f.sql); }
      catch (e) {
        if ((e as { code?: string }).code === "55P03") { // lock_not_available
          throw new MigrationError(`Migration ${f.name} waited more than ${LOCK_TIMEOUT.replace("s", " seconds")} for a table that a live request was using. `
            + "Nothing was applied. Deploy again.");
        }
        throw new MigrationError(`Migration ${f.name} failed: ${(e as Error).message}`);
      }
      await tx.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", [f.name, f.checksum]);
    }
    return { applied: pending.map((f) => f.name), pending: [], alreadyApplied: applied.length, missing };
  });
}

/** The migrations this database has not had yet, after the same checks as a run. Changes nothing. */
export async function pendingMigrations(db: Db, opts: Omit<MigrateOptions, "dryRun"> = {}): Promise<string[]> {
  return (await migrate(db, { ...opts, dryRun: true })).pending;
}

/** For scripts run against a real database: refuse while migrations are pending (R3.5). */
export async function requireMigrated(db: Db, opts: Omit<MigrateOptions, "dryRun"> = {}): Promise<void> {
  const pending = await pendingMigrations(db, opts);
  if (pending.length) {
    throw new MigrationError(`This database is missing these migrations: ${pending.join(", ")}. `
      + "Deploy the code first: production builds apply them. (Or run npm run db:migrate.)");
  }
}

const TEMPLATE = (shortName: string, created: string) => `-- ${shortName}
-- Created ${created} UTC.
--
-- Rules (CLAUDE.md, spec 2026-12-17-schema-migrations):
-- * Never change this file once production has applied it. Add a new file instead.
-- * In the same release as the code that uses it, only add: tables, columns that allow nulls or have a
--   default, indexes, backfills the old code tolerates.
-- * To remove or rename something, first ship code that no longer uses it, then drop it in a later release.
-- * Everything runs inside one transaction: no CREATE INDEX CONCURRENTLY, no VACUUM. Use SET LOCAL, never SET.
-- * SQL only: work on data inside the database, never by reading rows out.

`;

/** Starts a migration file named for the current UTC time (R1.1, R1.3). Returns its path. */
export function newMigration(shortName: string, opts: { dir?: string; now?: Date } = {}): string {
  const dir = opts.dir ?? MIGRATIONS_DIR;
  if (!SHORT_NAME.test(shortName)) {
    throw new MigrationError(`"${shortName}" is not a usable name: use lowercase letters, digits and dashes, like add-plot-notes.`);
  }
  const taken = existsSync(dir) ? readdirSync(dir).find((f) => f.slice(14) === `${shortName}.sql`) : undefined;
  if (taken) throw new MigrationError(`There is already a migration called ${shortName}: ${taken}. Pick another name.`);
  const iso = (opts.now ?? new Date()).toISOString(); // 2026-12-17T09:05:00.000Z
  const stamp = `${iso.slice(0, 10).replace(/-/g, "")}-${iso.slice(11, 16).replace(":", "")}`;
  const path = join(dir, `${stamp}-${shortName}.sql`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, TEMPLATE(shortName, `${iso.slice(0, 10)} ${iso.slice(11, 16)}`), { flag: "wx" });
  return path;
}

export interface DeployOptions {
  env: Record<string, string | undefined>;
  log: (line: string) => void;
  /** Opens the production database; tests pass an embedded one. */
  open: (url: string) => Promise<Db>;
  dir?: string;
}

/**
 * The API's Vercel build step (design section 5). Production builds apply pending migrations and throw on any error, which
 * fails the build so the live deployment stays (R3.1). Other builds apply nothing (R3.2, D3). Differences between
 * production and schema.ts are printed as warnings and never fail the build (R8.6, D10).
 */
export async function deploy({ env, log, open, dir }: DeployOptions): Promise<void> {
  if (env.VERCEL_ENV !== "production") {
    log(`Not a production build (VERCEL_ENV=${env.VERCEL_ENV || "not set"}): database migrations are not applied.`);
    return;
  }
  const url = env.DATABASE_URL;
  if (!url) throw new MigrationError("DATABASE_URL is not set for this production build.");
  let host: string;
  try { host = new URL(url).hostname; } catch { throw new MigrationError("DATABASE_URL is not a valid database address."); }
  log(`Database: ${host}`); // never the user name or password
  const db = await open(url);
  try {
    const r = await migrate(db, { dir });
    const n = r.alreadyApplied;
    log(r.applied.length ? `Applied:\n  ${r.applied.join("\n  ")}` : `Database is up to date (${n} migration${n === 1 ? "" : "s"}).`);
    try {
      const { describeSchema, compareSchemas } = await import("./schemaDescribe.js");
      const { schema } = await import("./schema.js");
      const diffs = compareSchemas(schema, await describeSchema(db));
      log(diffs.length ? `Production differs from schema.ts (warning, the build continues):\n  ${diffs.join("\n  ")}` : "Production matches schema.ts.");
    } catch (e) {
      log(`Warning: could not compare production with schema.ts (the build continues): ${(e as Error).message}`);
    }
  } finally { await db.close(); }
}

/** The warning for migrations the local database has from another branch. */
export function missingNote(missing: string[]): string {
  return `Note: your local database has migrations from another branch: ${missing.join(", ")}. `
    + "That is fine: they only add to the database. They will be in this branch too once it includes that work.";
}

// ---------- command line ----------

async function main(args: string[]) {
  const [command, ...rest] = args;
  await import("dotenv/config");
  if (command === "deploy") {
    const { openDb } = await import("./db.js");
    await deploy({ env: process.env, log: (l) => console.log(l), open: (url) => openDb(url, undefined) });
    return;
  }
  if (command === "new") {
    if (!rest[0]) throw new MigrationError("Give the migration a short name: npm run db:new -- add-plot-notes");
    const path = newMigration(rest[0]);
    console.log(`Created ${path}\nWrite the change in it, then run: npm run db:schema`);
    return;
  }
  if (command === "migrate") {
    const dryRun = rest.includes("--dry-run");
    const url = process.env.DATABASE_URL || undefined;
    const { openDb } = await import("./db.js");
    const db = await openDb(url, url ? undefined : process.env.PGLITE_DIR || "./.data/pglite");
    console.log(`Database: ${url ? new URL(url).hostname : "local embedded database"}`);
    try {
      const r = await migrate(db, { dryRun, embedded: !url });
      const upToDate = `Up to date (${r.alreadyApplied} migration${r.alreadyApplied === 1 ? "" : "s"} applied).`;
      if (dryRun) console.log(r.pending.length ? `Pending:\n  ${r.pending.join("\n  ")}` : upToDate);
      else console.log(r.applied.length ? `Applied:\n  ${r.applied.join("\n  ")}` : upToDate);
      if (r.missing.length) console.log(missingNote(r.missing));
    } finally { await db.close(); }
    return;
  }
  if (command === "schema") {
    const { generateSchemaText, SCHEMA_FILE } = await import("./schemaDescribe.js");
    const text = await generateSchemaText();
    const path = fileURLToPath(SCHEMA_FILE);
    const before = existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n?/g, "\n") : "";
    if (before === text) console.log(`${path} is already up to date.`);
    else { writeFileSync(path, text); console.log(`Wrote ${path}. Commit it with your migration.`); }
    return;
  }
  throw new MigrationError("Usage: tsx src/migrations.ts migrate [--dry-run] | new <short-name> | schema | deploy");
}

if (process.argv[1]?.endsWith("migrations.ts")) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof MigrationError ? e.message : e);
    process.exit(1);
  });
}
