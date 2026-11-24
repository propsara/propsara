import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, migrate, type Db } from "./db.js";
import { seed } from "./seed.js";
import { createApp } from "./app.js";
import type { Config } from "./config.js";

const cfg: Config = {
  port: 0, pgliteDir: "", jwtSecret: "test-secret", corsOrigin: "http://localhost", rateLimit: false, seedSamples: true,
  adminEmail: "admin@test.local", adminPassword: "admin-pass-123",
};
let db: Db, server: Server, base: string;

before(async () => {
  db = await openDb(undefined, undefined); // in-memory
  await migrate(db);
  await seed(db, cfg);
  server = createApp(db, cfg).listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
});
after(async () => { server.close(); await db.close(); });

async function call(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const plot = { title: "Test plot one", village: "Testville", type: "Residential", facing: "East", sizeSqYd: 100, pricePerSqYd: 10000 };

test("lists and filters seeded plots", async () => {
  const all = await call("GET", "/plots?limit=50");
  assert.equal(all.status, 200);
  assert.equal(all.body.total, 8);
  const f = await call("GET", "/plots?type=Commercial&sort=hi");
  assert.ok(f.body.items.every((p: any) => p.type === "Commercial"));
  assert.ok(f.body.items[0].totalPrice >= f.body.items.at(-1).totalPrice);
  assert.equal((await call("GET", "/plots?maxPrice=3000000")).body.items.every((p: any) => p.totalPrice <= 3000000), true);
  assert.equal((await call("GET", "/plots?q=secretariat")).body.total, 2);
  assert.equal((await call("GET", "/plots?type=Bogus")).status, 400);
});

test("auth, post-property moderation flow and favorites", async () => {
  assert.equal((await call("POST", "/plots", plot)).status, 401);

  const reg = await call("POST", "/auth/register", { name: "Sam", email: "Sam@Test.local", password: "password123" });
  assert.equal(reg.status, 201);
  assert.equal((await call("POST", "/auth/register", { name: "Sam", email: "sam@test.local", password: "password123" })).status, 409);
  assert.equal((await call("POST", "/auth/login", { email: "sam@test.local", password: "wrong" })).status, 401);
  const token = reg.body.token;

  const created = await call("POST", "/plots", plot, token);
  assert.equal(created.status, 201);
  assert.equal(created.body.status, "pending");
  const id = created.body.id;

  // Pending listing is hidden publicly but visible to its owner.
  assert.equal((await call("GET", `/plots/${id}`)).status, 404);
  assert.equal((await call("GET", `/plots/${id}`, undefined, token)).status, 200);
  assert.equal((await call("GET", "/admin/plots", undefined, token)).status, 403);

  const admin = (await call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token;
  const pending = await call("GET", "/admin/plots?status=pending", undefined, admin);
  assert.ok(pending.body.some((p: any) => p.id === id));
  assert.equal((await call("PATCH", `/admin/plots/${id}/status`, { status: "approved" }, admin)).status, 200);
  assert.equal((await call("GET", `/plots/${id}`)).status, 200);

  // Another user cannot edit it; owner edit sends it back to review.
  const other = (await call("POST", "/auth/register", { name: "Eve", email: "eve@test.local", password: "password123" })).body.token;
  assert.equal((await call("PUT", `/plots/${id}`, plot, other)).status, 403);
  const edited = await call("PUT", `/plots/${id}`, { ...plot, title: "Edited plot" }, token);
  assert.equal(edited.body.status, "pending");
  await call("PATCH", `/admin/plots/${id}/status`, { status: "approved" }, admin);

  assert.equal((await call("PUT", `/favorites/${id}`, undefined, token)).status, 204);
  assert.deepEqual((await call("GET", "/favorites/ids", undefined, token)).body, [id]);
  assert.equal((await call("GET", "/favorites", undefined, token)).body[0].title, "Edited plot");
  assert.equal((await call("DELETE", `/favorites/${id}`, undefined, token)).status, 204);

  assert.equal((await call("DELETE", `/plots/${id}`, undefined, token)).status, 204);
});

test("enquiries and buyer requirements reach the admin", async () => {
  assert.equal((await call("POST", "/enquiries", { name: "A", phone: "123" })).status, 400);
  assert.equal((await call("POST", "/enquiries", { plotId: 1, name: "Asha", phone: "+91 98765 43210", message: "Is it available?" })).status, 201);
  assert.equal((await call("POST", "/requirements", { name: "Ravi", phone: "9876543210", requirement: "200 sq.yd east facing", budgetMax: 5000000 })).status, 201);

  const admin = (await call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token;
  assert.equal((await call("GET", "/admin/enquiries")).status, 401);
  assert.equal((await call("GET", "/admin/enquiries", undefined, admin)).body[0].name, "Asha");
  assert.equal((await call("GET", "/admin/requirements", undefined, admin)).body[0].budgetMax, 5000000);
  assert.equal((await call("GET", "/admin/stats", undefined, admin)).body.requirements, 1);
});

test("plot-code lookup, village stats, nearby and map-area search", async () => {
  const hit = await call("GET", "/plot-code/sp-man-1000");
  assert.equal(hit.status, 200);
  assert.equal(hit.body.plot.village, "Mandadam");
  assert.ok(hit.body.nearby.length > 0 && hit.body.nearby[0].distanceKm >= 0);
  assert.equal(hit.body.village.count, 2);
  assert.equal((await call("GET", "/plot-code/nope-0000")).status, 404);

  const v = await call("GET", "/villages/Thullur");
  assert.equal(v.body.count, 2);
  assert.ok(v.body.minTotal <= v.body.maxTotal);
  assert.equal((await call("GET", "/villages/Nowhere")).status, 404);

  assert.ok((await call("GET", `/plots/${hit.body.plot.id}/nearby`)).body.length > 0);

  const box = await call("GET", "/plots?minLat=16.50&maxLat=16.52&minLng=80.49&maxLng=80.52&maxSize=300");
  assert.ok(box.body.total > 0 && box.body.items.every((p: any) => p.lat >= 16.5 && p.lat <= 16.52 && p.sizeSqYd <= 300));
});
