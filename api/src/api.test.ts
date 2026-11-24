import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, migrate, type Db } from "./db.js";
import { seed } from "./seed.js";
import { createApp } from "./app.js";
import type { Config } from "./config.js";

const cfg: Config = {
  port: 0, pgliteDir: "", jwtSecret: "test-secret", corsOrigin: "http://localhost", rateLimit: false, seedSamples: true, apcrdaLookup: false, apcrdaBase: "http://localhost:1",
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

const basePlot = { title: "Base plot", village: "Testville", type: "Residential", facing: "East", sizeSqYd: 100, pricePerSqYd: 10000 };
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

async function upload(plotId: number, token: string | undefined, bytes: Buffer, type = "image/jpeg") {
  const res = await fetch(`${base}/plots/${plotId}/photos`, {
    method: "POST",
    headers: { "content-type": type, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: new Uint8Array(bytes),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from("JFIF-fake-image-bytes-for-test")]);

test("photos: upload validation, ownership, serving, limits", async () => {
  const owner = (await call("POST", "/auth/register", { name: "Pia", email: "pia@test.local", password: "password123" })).body.token;
  const other = (await call("POST", "/auth/register", { name: "Omar", email: "omar@test.local", password: "password123" })).body.token;
  const admin = (await call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token;
  const plot = (await call("POST", "/plots", { ...basePlot, title: "Photo plot" }, owner)).body;

  assert.equal((await upload(plot.id, undefined, jpeg)).status, 401);
  assert.equal((await upload(plot.id, other, jpeg)).status, 403);
  assert.equal((await upload(plot.id, owner, Buffer.from("this is definitely not an image"))).status, 415);
  assert.equal((await upload(plot.id, owner, jpeg, "text/plain")).status, 415);

  const ok = await upload(plot.id, owner, jpeg);
  assert.equal(ok.status, 201);
  const img = await fetch(`${base}/photos/${ok.body.id}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get("content-type"), "image/jpeg");
  assert.match(img.headers.get("cache-control") ?? "", /immutable/);
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), jpeg);

  assert.deepEqual((await call("GET", `/plots/${plot.id}`, undefined, owner)).body.photoIds, [ok.body.id]);
  await call("PATCH", `/admin/plots/${plot.id}/status`, { status: "approved" }, admin);
  const listed = (await call("GET", "/plots?q=Photo%20plot")).body.items[0];
  assert.equal(listed.coverPhotoId, ok.body.id);
  assert.equal(listed.photoCount, 1);

  for (let i = 1; i < 8; i++) assert.equal((await upload(plot.id, owner, jpeg)).status, 201);
  assert.equal((await upload(plot.id, owner, jpeg)).status, 400);
  assert.equal((await call("DELETE", `/plots/${plot.id}/photos/${ok.body.id}`, undefined, other)).status, 403);
  assert.equal((await call("DELETE", `/plots/${plot.id}/photos/${ok.body.id}`, undefined, owner)).status, 204);
  assert.equal((await fetch(`${base}/photos/${ok.body.id}`)).status, 404);
});

test("approvals, documents and admin-only verification", async () => {
  const owner = (await call("POST", "/auth/register", { name: "Vik", email: "vik@test.local", password: "password123" })).body.token;
  const admin = (await call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token;
  const input = { ...basePlot, title: "Docs plot", approvalAuthority: "CRDA", approvalNumber: "LP/123/2024", docs: { ec: true, passbook: true } };
  assert.equal((await call("POST", "/plots", { ...input, approvalAuthority: "Nonsense" }, owner)).status, 400);
  const p = (await call("POST", "/plots", input, owner)).body;
  assert.equal(p.approvalAuthority, "CRDA");
  assert.deepEqual(p.docs, { ec: true, passbook: true });
  assert.equal(p.verifiedApproval, false);

  const v = { verifiedOwner: true, verifiedApproval: true, verifiedDocs: { ec: true } };
  assert.equal((await call("PATCH", `/admin/plots/${p.id}/verification`, v, owner)).status, 403);
  const done = (await call("PATCH", `/admin/plots/${p.id}/verification`, v, admin)).body;
  assert.equal(done.verifiedOwner, true);
  assert.equal(done.verifiedApproval, true);
  assert.deepEqual(done.verifiedDocs, { ec: true });

  // Owner edits send it back to review and clear approval/document verification (owner verification stays).
  const edited = (await call("PUT", `/plots/${p.id}`, { ...input, approvalNumber: "LP/999/2024" }, owner)).body;
  assert.equal(edited.status, "pending");
  assert.equal(edited.verifiedApproval, false);
  assert.deepEqual(edited.verifiedDocs, {});
  assert.equal(edited.verifiedOwner, true);
});

test("saved searches queue WhatsApp alerts when a matching plot is approved", async () => {
  const user = (await call("POST", "/auth/register", { name: "Sai", email: "sai@test.local", password: "password123" })).body.token;
  const admin = (await call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token;

  assert.equal((await call("POST", "/saved-searches", { name: "x", phone: "12", query: {} }, user)).status, 400);
  assert.equal((await call("GET", "/saved-searches")).status, 401);
  const made = await call("POST", "/saved-searches", { name: "Alert village", phone: "98765 43210", query: { village: "Alertville", maxPrice: 5000000 } }, user);
  assert.equal(made.status, 201);
  let list = (await call("GET", "/saved-searches", undefined, user)).body;
  assert.equal(list[0].phone, "919876543210");
  assert.equal(list[0].newCount, 0);

  // Non-matching plot (wrong village) and too-expensive plot do not alert.
  await call("POST", "/plots", { ...basePlot, village: "Elsewhere" }, admin);
  await call("POST", "/plots", { ...basePlot, village: "Alertville", pricePerSqYd: 900000 }, admin);
  assert.equal((await call("GET", "/admin/alerts", undefined, admin)).body.filter((a: any) => a.searchName === "Alert village").length, 0);

  // Matching plot posted by a user only alerts once an admin approves it.
  const owner = (await call("POST", "/auth/register", { name: "Rao", email: "rao@test.local", password: "password123" })).body.token;
  const mine = (await call("POST", "/plots", { ...basePlot, title: "Matching plot", village: "Alertville" }, owner)).body;
  assert.equal((await call("GET", "/admin/alerts", undefined, admin)).body.filter((a: any) => a.searchName === "Alert village").length, 0);
  await call("PATCH", `/admin/plots/${mine.id}/status`, { status: "approved" }, admin);

  const alerts = (await call("GET", "/admin/alerts", undefined, admin)).body.filter((a: any) => a.searchName === "Alert village");
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].phone, "919876543210");
  assert.equal(alerts[0].plot.id, mine.id);
  assert.equal((await call("GET", "/admin/alerts", undefined, user)).status, 403);

  list = (await call("GET", "/saved-searches", undefined, user)).body;
  assert.equal(list[0].newCount, 1);
  assert.equal((await call("POST", `/saved-searches/${made.body.id}/seen`, undefined, user)).status, 204);
  assert.equal((await call("GET", "/saved-searches", undefined, user)).body[0].newCount, 0);

  assert.equal((await call("PATCH", `/admin/alerts/${alerts[0].id}/sent`, undefined, admin)).status, 204);
  assert.equal((await call("GET", "/admin/alerts?sent=true", undefined, admin)).body.some((a: any) => a.id === alerts[0].id), true);
  assert.equal((await call("DELETE", `/saved-searches/${made.body.id}`, undefined, user)).status, 204);
});
