// The database's admin endpoints, behind the Admin page's System tab (spec 2026-12-22-admin-system-page, R3).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, type Db } from "./db.js";
import { MIGRATIONS_DIR, migrate, readMigrations } from "./migrations.js";
import { createApp } from "./app.js";
import { seed } from "./seed.js";
import type { Config } from "./config.js";
import { migrationsState } from "./database.js";
import { migrations as codeMigrations } from "./schema.js";

const cfg: Config = {
  port: 0, pgliteDir: "", jwtSecret: "t", corsOrigin: "http://localhost", rateLimit: false, seedSamples: false,
  apcrdaLookup: false, production: false, requirePhoneVerified: false, appUrl: "http://site.test", adminEmail: "admin@test.local", adminPassword: "admin-pass-123", leadsEmail: "",
};
const servers: Server[] = [];
const dbs: Db[] = [];

/** A fresh, migrated, seeded database behind the API, and an admin's sign-in. */
async function startApp() {
  const d = await openDb(undefined, undefined);
  dbs.push(d);
  await migrate(d);
  await seed(d, cfg);
  const srv = createApp(d, cfg).listen(0);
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
  return { d, call, admin };
}
const count = async (d: Db, sql: string) => (await d.query<{ n: number }>(sql)).rows[0].n;

after(async () => {
  for (const s of servers) { s.closeAllConnections?.(); s.close(); }
  for (const d of dbs) await d.close();
});

test("R5.1 only admins can read the database's state", async () => {
  const x = await startApp();
  const user = (await x.call("POST", "/auth/register", undefined, { name: "Uma", email: "uma@test.local", password: "password123", phone: "9876543210" })).body.token;
  for (const path of ["/admin/database/migrations", "/admin/database/schema-differences"]) {
    assert.equal((await x.call("GET", path)).status, 401, `${path} signed out`);
    assert.equal((await x.call("GET", path, user)).status, 403, `${path} as a user`);
  }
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

test("R3.2 R3.3 the tables are compared with schema.ts on request, and nothing is changed", async () => {
  const x = await startApp();
  const before = await count(x.d, "SELECT count(*)::int AS n FROM schema_migrations");
  assert.deepEqual((await x.call("GET", "/admin/database/schema-differences", x.admin)).body, { differences: [] });
  await x.d.query("ALTER TABLE plots ADD COLUMN made_by_hand int");
  assert.deepEqual((await x.call("GET", "/admin/database/schema-differences", x.admin)).body,
    { differences: ["column plots.made_by_hand: in the database, not in schema.ts"] });
  assert.equal(await count(x.d, "SELECT count(*)::int AS n FROM schema_migrations"), before);
});
