import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, type Db, type Tx } from "./db.js";
import { MigrationError, deploy, migrate, newMigration, pendingMigrations, readMigrations, requireMigrated } from "./migrations.js";

// Spec 2026-12-17-schema-migrations. Each test gets its own migrations folder and a fresh in-memory database.
const dirs: string[] = [];
const dbs: Db[] = [];
after(async () => {
  for (const d of dbs) await d.close();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function folder(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "propsara-migrations-"));
  dirs.push(dir);
  for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, name), sql);
  return dir;
}
async function fresh(): Promise<Db> {
  const db = await openDb(undefined, undefined);
  dbs.push(db);
  return db;
}
const exists = async (db: Db, table: string) =>
  (await db.query<{ t: string | null }>(`SELECT to_regclass('${table}')::text AS t`)).rows[0].t !== null;
const recorded = async (db: Db) =>
  (await db.query<{ name: string }>("SELECT name FROM schema_migrations ORDER BY name")).rows.map((r) => r.name);

const A = "20261217-0900-create-a.sql", B = "20261217-0905-create-b.sql", C = "20261217-0910-create-c.sql";

test("R2.1 R2.2 applies every file in name order and records it with a checksum; a second run applies nothing", async () => {
  const dir = folder({
    [B]: "ALTER TABLE a ADD COLUMN note TEXT NOT NULL DEFAULT '';",
    [A]: "CREATE TABLE a (id SERIAL PRIMARY KEY);",
  });
  const db = await fresh();
  const first = await migrate(db, { dir });
  assert.deepEqual(first, { applied: [A, B], pending: [], alreadyApplied: 0, missing: [] }, "A before B, though B was written first");
  assert.deepEqual(await recorded(db), [A, B]);
  const rows = (await db.query<{ checksum: string; applied_at: Date }>("SELECT checksum, applied_at FROM schema_migrations")).rows;
  assert.ok(rows.every((r) => /^[0-9a-f]{64}$/.test(r.checksum) && r.applied_at));
  await db.query("INSERT INTO a (note) VALUES ('x')");
  assert.deepEqual(await migrate(db, { dir }), { applied: [], pending: [], alreadyApplied: 2, missing: [] });
});

test("R2.1 a file older than the newest recorded one is still applied (two branches merged in either order)", async () => {
  const dir = folder({ [A]: "CREATE TABLE a (id INT);", [C]: "CREATE TABLE c (id INT);" });
  const db = await fresh();
  await migrate(db, { dir });
  writeFileSync(join(dir, B), "CREATE TABLE b (id INT);");
  assert.deepEqual((await migrate(db, { dir })).applied, [B]);
  assert.ok(await exists(db, "b"));
});

test("R2.2 a failing file rolls back the whole run, records nothing and names the file", async () => {
  const dir = folder({ [A]: "CREATE TABLE a (id INT);", [B]: "ALTER TABLE missing ADD COLUMN x INT;" });
  const db = await fresh();
  await assert.rejects(migrate(db, { dir }), (e: Error) => e instanceof MigrationError && e.message.startsWith(`Migration ${B} failed:`));
  assert.equal(await exists(db, "a"), false, "A ran in the same transaction and was rolled back");
  assert.equal(await exists(db, "schema_migrations"), false);
  // Once fixed, both apply.
  writeFileSync(join(dir, B), "ALTER TABLE a ADD COLUMN x INT;");
  assert.deepEqual((await migrate(db, { dir })).applied, [A, B]);
});

test("R2.3 two runs at once apply each file once", async () => {
  const dir = folder({ [A]: "CREATE TABLE a (id INT);", [B]: "INSERT INTO a VALUES (1);" });
  const db = await fresh();
  // The embedded database runs one transaction at a time; on Postgres the advisory lock makes the second run wait.
  const [r1, r2] = await Promise.all([migrate(db, { dir }), migrate(db, { dir })]);
  assert.deepEqual([r1.applied.length, r2.applied.length].sort(), [0, 2]);
  assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM a")).rows[0].n, 1, "the insert ran once");
});

test("R2.7 D9 a run waits at most 10 seconds for a table, and the limit ends with the run", async () => {
  const db = await fresh();
  const dir = folder({ [A]: "CREATE TABLE seen AS SELECT current_setting('lock_timeout') AS v;" });
  await migrate(db, { dir });
  assert.equal((await db.query<{ v: string }>("SELECT v FROM seen")).rows[0].v, "10s");
  assert.equal((await db.query<{ v: string }>("SELECT current_setting('lock_timeout') AS v")).rows[0].v, "0",
    "SET LOCAL does not stay on the connection");

  // Postgres reports a lock wait past lock_timeout as SQLSTATE 55P03. The embedded database has one connection, so
  // nothing can hold a table against it: simulate the error for B.
  const busy: Db = {
    ...db,
    transaction: (fn) => db.transaction((tx) => fn({
      query: tx.query,
      exec: async (sql) => {
        if (sql.includes("busy")) throw Object.assign(new Error("canceling statement due to lock timeout"), { code: "55P03" });
        return tx.exec(sql);
      },
    } as Tx)),
  };
  writeFileSync(join(dir, B), "ALTER TABLE seen ADD COLUMN busy INT;");
  writeFileSync(join(dir, C), "CREATE TABLE c (id INT);");
  await assert.rejects(migrate(busy, { dir }),
    new RegExp(`^MigrationError: Migration ${B} waited more than 10 seconds for a table that a live request was using\\. Nothing was applied\\. Deploy again\\.$`));
  assert.deepEqual(await recorded(db), [A], "nothing from the run was recorded");
  assert.equal(await exists(db, "c"), false);
});

test("R2.4 a changed or missing applied file stops the run before anything is applied; locally a missing one is only noted", async () => {
  const dir = folder({ [A]: "CREATE TABLE a (id INT);" });
  const db = await fresh();
  await migrate(db, { dir });
  writeFileSync(join(dir, C), "CREATE TABLE c (id INT);"); // pending, must not run

  writeFileSync(join(dir, A), "CREATE TABLE a (id BIGINT);");
  await assert.rejects(migrate(db, { dir }), new RegExp(`^MigrationError: ${A} has changed since it was applied`));
  await assert.rejects(migrate(db, { dir, embedded: true }), /delete api\/\.data\/pglite to start it again\.$/, "locally it says how to start again");

  unlinkSync(join(dir, A));
  await assert.rejects(migrate(db, { dir }), new RegExp(`${A} was applied to this database but is no longer in api/migrations\\. Put it back\\.$`));
  assert.equal(await exists(db, "c"), false);

  // The local database after switching to a branch without A: A is another branch's migration, so C still applies.
  assert.deepEqual(await migrate(db, { dir, dryRun: true, embedded: true }), { applied: [], pending: [C], alreadyApplied: 1, missing: [A] });
  assert.deepEqual(await migrate(db, { dir, embedded: true }), { applied: [C], pending: [], alreadyApplied: 1, missing: [A] });
  assert.equal(await exists(db, "c"), true);
});

test("R2.5 line endings do not change a file's checksum", () => {
  const sql = "CREATE TABLE a (\n  id INT\n);\n";
  const [lf] = readMigrations(folder({ [A]: sql }));
  const [crlf] = readMigrations(folder({ [A]: sql.replace(/\n/g, "\r\n") }));
  assert.equal(crlf.checksum, lf.checksum);
  assert.equal(crlf.sql, lf.sql);
});

test("R1.4 badly named, non-transactional, session-changing and empty files are refused before anything runs", async () => {
  const refused: [string, string, RegExp][] = [
    ["create-a.sql", "CREATE TABLE a (id INT);", /named YYYYMMDD-HHMM-short-name\.sql/],
    ["20261217-0900-Create_A.sql", "CREATE TABLE a (id INT);", /named YYYYMMDD-HHMM-short-name\.sql/],
    [A, "CREATE TABLE a (id INT);\nCREATE INDEX CONCURRENTLY a_idx ON a (id);", /CONCURRENTLY cannot run inside a transaction/],
    [A, "CREATE TABLE a (id INT);\nVACUUM a;", /VACUUM cannot run inside a transaction/],
    [A, "SET statement_timeout = '5min';\nCREATE TABLE a (id INT);", /use SET LOCAL/],
    [A, "CREATE TABLE a (id INT);\nRESET statement_timeout;", /RESET changes the session/],
    [A, "-- add-a\n-- only the template's comments\n\n", /has no statements/],
  ];
  for (const [name, sql, message] of refused) {
    const db = await fresh();
    await assert.rejects(migrate(db, { dir: folder({ [name]: sql, [B]: "CREATE TABLE b (id INT);" }) }), message, name);
    assert.equal(await exists(db, "schema_migrations"), false, `${name}: nothing ran`);
    assert.equal(await exists(db, "b"), false);
  }
  // Allowed: SET LOCAL, SET CONSTRAINTS, SET inside UPDATE and ALTER, and the refused words inside comments.
  const db = await fresh();
  const ok = folder({
    [A]: "-- not VACUUM, not CONCURRENTLY\nSET LOCAL lock_timeout = '5s';\nSET CONSTRAINTS ALL DEFERRED;\nCREATE TABLE a (id INT, n INT);\n"
      + "UPDATE a\nSET n = 1;\nALTER TABLE a ALTER COLUMN n SET DEFAULT 0;\n/* SET x = 1; */",
  });
  assert.deepEqual((await migrate(db, { dir: ok })).applied, [A]);
});

test("R2.6 a dry run lists pending files and creates nothing", async () => {
  const dir = folder({ [A]: "CREATE TABLE a (id INT);", [B]: "CREATE TABLE b (id INT);" });
  const db = await fresh();
  assert.deepEqual(await migrate(db, { dir, dryRun: true }), { applied: [], pending: [A, B], alreadyApplied: 0, missing: [] });
  assert.equal(await exists(db, "schema_migrations"), false);
  assert.equal(await exists(db, "a"), false);
  await migrate(db, { dir });
  writeFileSync(join(dir, C), "CREATE TABLE c (id INT);");
  assert.deepEqual(await pendingMigrations(db, { dir }), [C]);
  assert.equal(await exists(db, "c"), false);
});

test("R3.5 requireMigrated refuses while migrations are pending, naming them", async () => {
  const dir = folder({ [A]: "CREATE TABLE a (id INT);" });
  const db = await fresh();
  await assert.rejects(requireMigrated(db, { dir }), new RegExp(`missing these migrations: ${A}\\. Deploy the code first`));
  await migrate(db, { dir });
  await requireMigrated(db, { dir });
});

test("R1.1 R1.3 db:new starts a well-named file from the template and refuses a bad or repeated name", async () => {
  const dir = folder();
  const path = newMigration("add-plot-notes", { dir, now: new Date("2026-12-17T09:05:42Z") });
  assert.equal(path, join(dir, "20261217-0905-add-plot-notes.sql"));
  const text = readFileSync(path, "utf8");
  assert.match(text, /^-- add-plot-notes\n-- Created 2026-12-17 09:05 UTC\./);
  assert.match(text, /Never change this file once production has applied it/);
  assert.match(text, /Use SET LOCAL, never SET/);
  // Until it has a statement, the runner refuses it, so an empty file is never recorded.
  await assert.rejects(migrate(await fresh(), { dir }), /has no statements/);

  assert.throws(() => newMigration("Add Notes", { dir }), /lowercase letters, digits and dashes/);
  assert.throws(() => newMigration("add-plot-notes", { dir, now: new Date("2026-12-18T10:00:00Z") }),
    /already a migration called add-plot-notes: 20261217-0905-add-plot-notes\.sql/);
  assert.deepEqual(readdirSync(dir), ["20261217-0905-add-plot-notes.sql"]);
});

// ---- The Vercel build step (design section 5) ----

const NEON = "postgres://neon_user:s3cret@ep-test-123.ap-south-1.aws.neon.tech/neondb?sslmode=require";
/** An embedded database standing in for production; deploy closes what it opens, so closing is left to the test. */
async function production(): Promise<{ db: Db; open: (url: string) => Promise<Db>; urls: string[] }> {
  const db = await fresh();
  const urls: string[] = [];
  return { db, urls, open: async (url) => { urls.push(url); return { ...db, close: async () => {} }; } };
}

test("R3.2 D3 a build that is not production applies nothing and says so", async () => {
  for (const [env, shown] of [[{ VERCEL_ENV: "preview", DATABASE_URL: NEON }, "preview"], [{ DATABASE_URL: NEON }, "not set"]] as const) {
    const lines: string[] = [];
    await deploy({ env, log: (l) => lines.push(l), open: () => assert.fail("a preview must not open the database") });
    assert.deepEqual(lines, [`Not a production build (VERCEL_ENV=${shown}): database migrations are not applied.`]);
  }
});

test("R3.1 a production build without DATABASE_URL fails", async () => {
  await assert.rejects(deploy({ env: { VERCEL_ENV: "production" }, log: () => {}, open: () => assert.fail("nothing to open") }),
    /^MigrationError: DATABASE_URL is not set for this production build\.$/);
});

test("R3.1 R8.6 D10 a production build applies pending migrations, shows the host but not the password, and compares with schema.ts", async () => {
  const p = await production();
  const lines: string[] = [];
  const env = { VERCEL_ENV: "production", DATABASE_URL: NEON };
  await deploy({ env, log: (l) => lines.push(l), open: p.open });
  assert.deepEqual(p.urls, [NEON]);
  assert.deepEqual(lines, [
    "Database: ep-test-123.ap-south-1.aws.neon.tech",
    `Applied:\n  ${readMigrations().map((m) => m.name).join("\n  ")}`,
    "Production matches schema.ts.",
  ]);
  assert.ok(!lines.join("\n").includes("s3cret") && !lines.join("\n").includes("neon_user"), "no credentials in the build log");

  // As on the first real deploy: the old APCRDA tables are still there, and say the phone index was never made.
  await p.db.exec("CREATE TABLE apcrda_cache (code TEXT PRIMARY KEY); DROP INDEX users_phone_uq;");
  lines.length = 0;
  await deploy({ env, log: (l) => lines.push(l), open: p.open });
  assert.deepEqual(lines, [
    "Database: ep-test-123.ap-south-1.aws.neon.tech",
    `Database is up to date (${readMigrations().length} migrations).`,
    "Production differs from schema.ts (warning, the build continues):\n"
      + "  table apcrda_cache: in production, not in schema.ts\n"
      + "  index users_phone_uq: in schema.ts, missing in production",
  ]);
});

test("R3.1 a failing migration fails the production build and applies nothing", async () => {
  const p = await production();
  const dir = folder({ [A]: "CREATE TABLE a (id INT);", [B]: "ALTER TABLE missing ADD COLUMN x INT;" });
  await assert.rejects(deploy({ env: { VERCEL_ENV: "production", DATABASE_URL: NEON }, log: () => {}, open: p.open, dir }),
    new RegExp(`^MigrationError: Migration ${B} failed:`));
  assert.equal(await exists(p.db, "a"), false);
  assert.equal(await exists(p.db, "schema_migrations"), false);
});
