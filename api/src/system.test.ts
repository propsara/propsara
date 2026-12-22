// The endpoints behind the admin System page (spec 2026-12-22-admin-system-page). Updates run against a fake of
// APCRDA's services (lpsTestArcgis.ts); nothing talks to APCRDA.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, type Db } from "./db.js";
import { MIGRATIONS_DIR, migrate, readMigrations } from "./migrations.js";
import { createApp } from "./app.js";
import { seed } from "./seed.js";
import type { Config } from "./config.js";
import { layers, resetFake, startFakeArcgis } from "./lpsTestArcgis.js";
import { MISSING_MIGRATIONS, migrationsState, type RunView } from "./system.js";
import { migrations as codeMigrations } from "./schema.js";

let fake: ReturnType<typeof startFakeArcgis>;
let cfg: Config;
const servers: Server[] = [];
const dbs: Db[] = [];
const dirs: string[] = [];

/** A fresh, migrated, seeded database behind the API. `pending` collects the work started after a response. */
async function startApp(opts: { migrationsDir?: string } = {}) {
  const d = await openDb(undefined, undefined);
  dbs.push(d);
  await migrate(d, { dir: opts.migrationsDir });
  await seed(d, cfg);
  const pending: Promise<unknown>[] = [];
  const srv = createApp(d, cfg, { background: (p) => { pending.push(p); }, sync: { allowedHosts: ["localhost"], delayMs: 0, retryBaseMs: 1 } }).listen(0);
  servers.push(srv);
  const url = `http://localhost:${(srv.address() as AddressInfo).port}/api`;
  const call = async (method: string, path: string, token?: string, body?: unknown) => {
    const r = await fetch(url + path, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const t = await r.text();
    return { status: r.status, body: t ? JSON.parse(t) : null };
  };
  const admin = (await call("POST", "/auth/login", undefined, { email: cfg.adminEmail, password: cfg.adminPassword })).body.token as string;
  /** Waits for every update started so far. */
  const settle = async () => { await Promise.all(pending.splice(0)); };
  return { d, call, admin, settle, pending };
}
const count = async (d: Db, sql: string) => (await d.query<{ n: number }>(sql)).rows[0].n;
const runs = async (x: Awaited<ReturnType<typeof startApp>>, q = "") => (await x.call("GET", `/admin/apcrda/runs${q}`, x.admin)).body as RunView[];

before(() => {
  fake = startFakeArcgis();
  cfg = {
    port: 0, pgliteDir: "", jwtSecret: "t", corsOrigin: "http://localhost", rateLimit: false, seedSamples: false,
    apcrdaLookup: true, production: false, requirePhoneVerified: false, appUrl: "http://site.test", adminEmail: "admin@test.local", adminPassword: "admin-pass-123", leadsEmail: "",
    apcrdaGisRoot: fake.root,
  };
});
beforeEach(() => { resetFake(); fake.hold(null); });
after(async () => {
  fake.close();
  for (const s of servers) { s.closeAllConnections?.(); s.close(); }
  for (const d of dbs) await d.close();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

test("R5.1 only admins can use the System endpoints, and no one else can start an update", async () => {
  const x = await startApp();
  const user = (await x.call("POST", "/auth/register", undefined, { name: "Uma", email: "uma@test.local", password: "password123", phone: "9876543210" })).body.token;
  const endpoints: [string, string][] = [["GET", "/admin/apcrda"], ["GET", "/admin/apcrda/runs"], ["POST", "/admin/apcrda/runs"],
    ["GET", "/admin/database/migrations"], ["GET", "/admin/database/schema-differences"]];
  for (const [method, path] of endpoints) {
    assert.equal((await x.call(method, path)).status, 401, `${method} ${path} signed out`);
    assert.equal((await x.call(method, path, user)).status, 403, `${method} ${path} as a user`);
  }
  assert.equal(x.pending.length, 0);
  assert.equal(await count(x.d, "SELECT count(*)::int AS n FROM lps_sync"), 0, "no run was recorded");
});

test("R2.2 R2.3 R2.6 an update answers at once, carries on after the response, and only one runs at a time", async () => {
  const x = await startApp();
  assert.deepEqual((await x.call("GET", "/admin/apcrda", x.admin)).body, { copy: null, pictures: { count: 0, megabytes: 0 } });

  let release!: () => void;
  fake.hold(new Promise<void>((r) => { release = r; })); // APCRDA does not answer until released
  const started = await x.call("POST", "/admin/apcrda/runs", x.admin);
  assert.equal(started.status, 202, "answered while the sync is still waiting on APCRDA");
  assert.equal(typeof started.body.id, "number");
  assert.equal(x.pending.length, 1);

  const [running] = await runs(x);
  assert.equal(running.outcome, "running");
  assert.equal(running.startedFrom, "admin");
  assert.equal(running.startedBy, "Admin", "the admin who started it");

  const again = await x.call("POST", "/admin/apcrda/runs", x.admin);
  assert.equal(again.status, 409);
  assert.match(again.body.error, /^An update has been running since \d{1,2}:\d{2}\s?(am|pm)\.$/i);
  assert.equal(x.pending.length, 1, "the second start started nothing");

  release();
  await x.settle();
  const [done] = await runs(x);
  assert.equal(done.id, started.body.id);
  assert.equal(done.outcome, "updated");
  assert.equal(done.plots, 7);
  assert.equal(done.error, null);
  assert.ok(done.seconds !== null && done.seconds >= 0);
  const state = (await x.call("GET", "/admin/apcrda", x.admin)).body;
  assert.equal(state.copy.plots, 7);
  assert.ok(state.copy.copiedAt);
  assert.equal((await x.call("GET", "/apcrda/status")).body.plots, 7, "the site uses the new copy");
});

test("R2.8 R2.9 a failed update is recorded with its reason and leaves the copy in use", async () => {
  const x = await startApp();
  assert.equal((await x.call("POST", "/admin/apcrda/runs", x.admin)).status, 202);
  await x.settle();
  const copy = (await x.call("GET", "/admin/apcrda", x.admin)).body.copy;

  layers["ONLINEGISMAP/MapServer/6"].failAlways = new Set([0]);
  assert.equal((await x.call("POST", "/admin/apcrda/runs", x.admin)).status, 202);
  await x.settle();
  const [failed] = await runs(x);
  assert.equal(failed.outcome, "failed");
  assert.match(failed.error!, /^Could not read ONLINEGISMAP\/MapServer\/6\/query from APCRDA: HTTP 500\nNothing was changed/);
  assert.equal(failed.plots, null);
  assert.deepEqual((await x.call("GET", "/admin/apcrda", x.admin)).body.copy, copy, "the copy in use is unchanged");

  resetFake(3);
  assert.equal((await x.call("POST", "/admin/apcrda/runs", x.admin)).status, 202);
  await x.settle();
  const [smaller] = await runs(x);
  assert.equal(smaller.outcome, "failed", "a much smaller copy is an error for now");
  assert.match(smaller.error!, /much fewer than the 7/);
  assert.equal((await x.d.query("SELECT error_kind FROM lps_sync WHERE id = $1", [smaller.id])).rows[0].error_kind, "smaller");
  assert.deepEqual((await x.call("GET", "/admin/apcrda", x.admin)).body.copy, copy);
});

test("R2.5 a run unfinished for 10 minutes shows as stopped, and the next update marks it and goes ahead", async () => {
  const x = await startApp();
  const old = (await x.d.query<{ id: number }>("INSERT INTO lps_sync (source, started_at) VALUES ('x', now() - interval '11 minutes') RETURNING id")).rows[0].id;
  const [stale] = await runs(x);
  assert.equal(stale.outcome, "stopped");
  assert.equal(stale.error, "Stopped before it finished.");
  assert.equal(stale.finishedAt, null, "reading does not change it");

  assert.equal((await x.call("POST", "/admin/apcrda/runs", x.admin)).status, 202);
  await x.settle();
  const list = await runs(x);
  assert.equal(list[0].outcome, "updated");
  const marked = list.find((r) => r.id === old)!;
  assert.equal(marked.outcome, "stopped");
  assert.ok(marked.finishedAt, "the new start recorded it as stopped");
});

test("R2.7 the history is the newest runs first, 10 unless asked otherwise", async () => {
  const x = await startApp();
  for (let i = 0; i < 12; i++) {
    await x.d.query(
      `INSERT INTO lps_sync (source, started_at, finished_at, ok, counts, error) VALUES ('x', now() - make_interval(hours => $1::int), now() - make_interval(hours => $1::int) + interval '90 seconds', $2, $3::jsonb, $4)`,
      [12 - i, i % 3 !== 0, JSON.stringify(i % 3 ? { plots: 1000 + i } : {}), i % 3 ? null : "APCRDA's layers are not as expected, so nothing was changed:\n  plots: …"]);
  }
  const list = await runs(x);
  assert.equal(list.length, 10);
  assert.deepEqual(list.map((r) => r.id), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
  assert.deepEqual(list[0], {
    id: 12, startedAt: list[0].startedAt, finishedAt: list[0].finishedAt, seconds: 90, outcome: "updated", plots: 1011,
    startedFrom: "command", startedBy: null, error: null,
  });
  assert.equal(list[1].outcome, "updated");
  assert.equal(list[2].outcome, "failed");
  assert.equal(list[2].plots, null);
  assert.match(list[2].error!, /^APCRDA's layers are not as expected/);
  assert.deepEqual((await runs(x, "?limit=1")).map((r) => r.id), [12]);
  assert.equal((await x.call("GET", "/admin/apcrda/runs?limit=0", x.admin)).status, 400);
  assert.equal((await x.call("GET", "/admin/apcrda/runs?limit=51", x.admin)).status, 400);
});

test("R3.1 the database's migrations against this code's: up to date, missing, unknown, and before the first", async () => {
  const x = await startApp();
  const names: readonly string[] = codeMigrations;
  assert.deepEqual(names, readMigrations(MIGRATIONS_DIR).map((m) => m.name), "schema.ts lists every migration file");
  const up = (await x.call("GET", "/admin/database/migrations", x.admin)).body;
  assert.equal(up.applied, names.length);
  assert.equal(up.latest.name, names.at(-1));
  assert.ok(!Number.isNaN(Date.parse(up.latest.appliedAt)));
  assert.deepEqual([up.missing, up.unknown], [[], []]);

  await x.d.query("DELETE FROM schema_migrations WHERE name = $1", [names.at(-1)]);
  await x.d.query("INSERT INTO schema_migrations (name, checksum) VALUES ('20991231-2359-from-a-newer-version.sql', 'x')");
  const behind = (await x.call("GET", "/admin/database/migrations", x.admin)).body;
  assert.deepEqual(behind.missing, [names.at(-1)]);
  assert.deepEqual(behind.unknown, ["20991231-2359-from-a-newer-version.sql"]);

  const bare = await openDb(undefined, undefined);
  dbs.push(bare);
  assert.deepEqual(await migrationsState(bare), { applied: 0, latest: null, missing: [...names], unknown: [] });
});

test("R2.11 no update while migrations are missing; a database behind the code gets a plain answer, not a 500", async () => {
  const x = await startApp();
  await x.d.query("DELETE FROM schema_migrations WHERE name = $1", [codeMigrations.at(-1)]);
  const refused = await x.call("POST", "/admin/apcrda/runs", x.admin);
  assert.deepEqual([refused.status, refused.body.error], [409, MISSING_MIGRATIONS]);
  assert.equal(x.pending.length, 0);
  assert.equal(await count(x.d, "SELECT count(*)::int AS n FROM lps_sync"), 0);

  // A database that really lacks the run table's new columns, as production would before its build migrates.
  const dir = mkdtempSync(join(tmpdir(), "propsara-older-"));
  dirs.push(dir);
  for (const name of codeMigrations.slice(0, -1)) copyFileSync(join(MIGRATIONS_DIR, name), join(dir, name));
  const older = await startApp({ migrationsDir: dir });
  const r = await older.call("GET", "/admin/apcrda/runs", older.admin);
  assert.deepEqual([r.status, r.body.error], [503, MISSING_MIGRATIONS]);
  assert.equal((await older.call("POST", "/admin/apcrda/runs", older.admin)).status, 409);
  assert.deepEqual((await older.call("GET", "/admin/database/migrations", older.admin)).body.missing, [codeMigrations.at(-1)]);
});

test("R3.2 R3.3 the tables are compared with schema.ts on request, and nothing is changed", async () => {
  const x = await startApp();
  const before = await count(x.d, "SELECT count(*)::int AS n FROM schema_migrations");
  assert.deepEqual((await x.call("GET", "/admin/database/schema-differences", x.admin)).body, { differences: [] });
  await x.d.query("ALTER TABLE plots ADD COLUMN made_by_hand int");
  assert.deepEqual((await x.call("GET", "/admin/database/schema-differences", x.admin)).body,
    { differences: ["column plots.made_by_hand: in the database, not in schema.ts"] });
  assert.equal(await count(x.d, "SELECT count(*)::int AS n FROM schema_migrations"), before);
});
