import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, type Db } from "./db.js";
import { migrate, readMigrations } from "./migrations.js";
import { seed } from "./seed.js";
import { createApp } from "./app.js";
import type { Config } from "./config.js";
import type { Mail, Mailer } from "./mail.js";

// Collects the emails the app would send.
const outbox: Mail[] = [];
const mailer: Mailer = { name: "test", async send(m) { outbox.push(m); } };
// Most tests are not about email, so new accounts are verified automatically unless a test turns this off.
let autoVerify = true;

const cfg: Config = {
  port: 0, pgliteDir: "", jwtSecret: "test-secret", corsOrigin: "http://localhost", rateLimit: false, seedSamples: true, apcrdaLookup: false, production: false, requirePhoneVerified: false, appUrl: "http://site.test",
  whatsappNumber: "919000000000", whatsappVerifyToken: "verify-me", whatsappAppSecret: "app-secret",
  adminEmail: "admin@test.local", adminPassword: "admin-pass-123", leadsEmail: "sales@test.local",
};
let db: Db, server: Server, base: string;

before(async () => {
  db = await openDb(undefined, undefined); // in-memory
  await migrate(db);
  await seed(db, cfg);
  server = createApp(db, cfg, { mailer }).listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
});
after(async () => { server.close(); await db.close(); });

let phoneSeq = 800000000; // phone numbers must be unique, so every default sign-up gets its own
async function call(method: string, path: string, body?: unknown, token?: string) {
  // Sign-up needs a phone number; most tests are not about that, so fill one in.
  if (path === "/auth/register" && body && typeof body === "object" && !("phone" in body)) body = { ...body, phone: `9${String(++phoneSeq).padStart(9, "0")}` };
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const out = { status: res.status, body: text ? JSON.parse(text) : null };
  if (autoVerify && path === "/auth/register" && res.status === 201) await db.query("UPDATE users SET email_verified = true, phone_verified = true WHERE id = $1", [out.body.user.id]);
  return out;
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

test("auth and post-property moderation flow", async () => {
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

  // Availability: inactive hides it, sold keeps the page but takes it out of search and enquiries.
  const inList = async () => (await call("GET", "/plots")).body.items.some((x: any) => x.id === id);
  assert.equal(await inList(), true);
  assert.equal((await call("PATCH", `/plots/${id}/availability`, { availability: "inactive" }, other)).status, 403);
  assert.equal((await call("PATCH", `/plots/${id}/availability`, { availability: "bogus" }, token)).status, 400);
  assert.equal((await call("PATCH", `/plots/${id}/availability`, { availability: "inactive" }, token)).body.availability, "inactive");
  assert.equal(await inList(), false);
  assert.equal((await call("GET", `/plots/${id}`)).status, 404, "inactive is hidden from the public");
  assert.equal((await call("GET", `/plots/${id}`, undefined, token)).status, 200, "but not from its owner");
  const sold = (await call("PATCH", `/plots/${id}/availability`, { availability: "sold" }, token)).body;
  assert.equal(sold.availability, "sold"); assert.ok(sold.soldAt);
  assert.equal(await inList(), false);
  assert.equal((await call("GET", `/plots/${id}`)).body.availability, "sold", "a shared link still opens, marked sold");
  assert.equal((await call("POST", "/enquiries", { plotId: id, name: "Buyer", phone: "9876500000", message: "Hi", consent: true })).status, 409);
  assert.equal((await call("PATCH", `/plots/${id}/availability`, { availability: "active" }, token)).body.soldAt, null);
  assert.equal(await inList(), true);

  // Favorites were removed.
  assert.equal((await call("PUT", `/favorites/${id}`, undefined, token)).status, 404);

  assert.equal((await call("DELETE", `/plots/${id}`, undefined, token)).status, 204);
});

test("enquiries and buyer requirements reach the admin", async () => {
  outbox.length = 0;
  assert.equal((await call("POST", "/enquiries", { name: "A", phone: "123" })).status, 400);
  assert.equal(outbox.length, 0, "an invalid enquiry sends nothing");
  // Phone is required, and so is agreeing to be contacted.
  assert.equal((await call("POST", "/enquiries", { name: "Asha", phone: "", message: "Hi", consent: true })).status, 400);
  assert.equal((await call("POST", "/enquiries", { name: "Asha", phone: "12345", message: "Hi", consent: true })).status, 400, "too short to be a phone number");
  const noConsent = await call("POST", "/enquiries", { plotId: 1, name: "Asha", phone: "98765 43210", message: "Hi" });
  assert.equal(noConsent.status, 400);
  assert.match(JSON.stringify(noConsent.body.details), /agree to be contacted/i);
  assert.equal((await call("POST", "/enquiries", { plotId: 1, name: "Asha", phone: "98765 43210", message: "Hi", consent: false })).status, 400);
  assert.equal((await call("POST", "/requirements", { name: "Ravi", phone: "9876543210", requirement: "200 sq.yd east facing" })).status, 400);
  assert.equal(outbox.length, 0, "nothing is sent without consent");
  assert.equal((await call("POST", "/enquiries", { plotId: 1, name: "Asha", phone: "+91 98765 43210", message: "Is it available?", consent: true })).status, 201);
  assert.equal((await call("POST", "/requirements", { name: "Ravi", phone: "9876543210", requirement: "200 sq.yd east facing", budgetMax: 5000000, consent: true })).status, 201);
  // The sales team is emailed about each lead.
  assert.deepEqual(outbox.map((m) => m.to), ["sales@test.local", "sales@test.local"]);
  assert.match(outbox[0].subject, /^New plot enquiry: Asha \(/);
  assert.match(outbox[0].text, /Phone: 919876543210|Phone: \+91 98765 43210/);
  assert.match(outbox[0].text, /Message: Is it available\?/);
  assert.match(outbox[1].subject, /^New buyer requirement: Ravi/);
  assert.match(outbox[1].text, /Budget: ₹50,00,000/);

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

// ---- Email verification and phone numbers ----
const tokenFrom = (m: Mail) => /token=([0-9a-f]{64})/.exec(m.text)![1];
const ageTokens = () => db.query("UPDATE email_tokens SET created_at = now() - interval '2 minutes'");

test("email verification: unverified accounts are limited, links are single-use and expire", async () => {
  autoVerify = false;
  try {
    outbox.length = 0;
    const reg = await call("POST", "/auth/register", { name: "Eli", email: "Eli@Test.local", password: "password123", phone: "+91 98765-43210" });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.emailSent, true);
    assert.equal(reg.body.user.emailVerified, false);
    assert.equal(reg.body.user.phone, "919876543210");
    assert.equal(reg.body.user.phoneVerified, false);
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].to, "eli@test.local");
    assert.match(outbox[0].text, /^.*Hi Eli/s);
    assert.match(outbox[0].text, /http:\/\/site\.test\/verify-email\?token=[0-9a-f]{64}/);
    const jwt = reg.body.token;
    const token1 = tokenFrom(outbox[0]);

    // Unverified: can browse, but not post or save searches. Only a hash of the email token is ever stored.
    assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.emailVerified, false);
    assert.equal((await call("POST", "/plots", plot, jwt)).status, 403);
    assert.equal((await call("POST", "/saved-searches", { name: "Mine", phone: "9876543210", query: {} }, jwt)).status, 403);

    // Bad links and the resend limit.
    assert.equal((await call("POST", "/auth/verify-email", { token: "x".repeat(64) })).status, 400);
    assert.equal((await call("POST", "/auth/verify-email", { token: "short" })).status, 400);
    assert.equal((await call("POST", "/auth/resend-verification")).status, 401);
    assert.equal((await call("POST", "/auth/resend-verification", undefined, jwt)).status, 429);

    // A new email invalidates the old link.
    await ageTokens();
    assert.equal((await call("POST", "/auth/resend-verification", undefined, jwt)).status, 204);
    assert.equal(outbox.length, 2);
    assert.equal((await call("POST", "/auth/verify-email", { token: token1 })).status, 400);

    // Expired links do not work.
    const token2 = tokenFrom(outbox[1]);
    await db.query("UPDATE email_tokens SET expires_at = now() - interval '1 minute'");
    assert.equal((await call("POST", "/auth/verify-email", { token: token2 })).status, 400);

    // Fresh link works once.
    await ageTokens();
    assert.equal((await call("POST", "/auth/resend-verification", undefined, jwt)).status, 204);
    const token3 = tokenFrom(outbox[2]);
    const done = await call("POST", "/auth/verify-email", { token: token3 });
    assert.equal(done.status, 200);
    assert.equal(done.body.user.emailVerified, true);
    assert.equal((await call("POST", "/auth/verify-email", { token: token3 })).status, 400);
    assert.equal((await db.query("SELECT 1 FROM email_tokens WHERE user_id = $1", [reg.body.user.id])).rows.length, 0, "used links are deleted");

    // A verified email is not enough: the mobile number must be verified too.
    assert.equal((await call("POST", "/plots", plot, jwt)).status, 403);
    await db.query("UPDATE users SET phone_verified = true WHERE id = $1", [reg.body.user.id]);
    assert.equal((await call("POST", "/plots", plot, jwt)).status, 201);
    assert.equal((await call("POST", "/auth/resend-verification", undefined, jwt)).status, 400);
    assert.equal((await call("POST", "/auth/login", { email: "eli@test.local", password: "password123" })).body.user.emailVerified, true);
  } finally { autoVerify = true; }
});

test("sign-up still works when email cannot be sent", async () => {
  autoVerify = false;
  try {
    const failing: Mailer = { name: "broken", async send() { throw new Error("smtp down"); } };
    const a = createApp(db, cfg, { mailer: failing }).listen(0);
    const r1 = await fetch(`http://localhost:${(a.address() as AddressInfo).port}/api/auth/register`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Fay", email: "fay@test.local", password: "password123", phone: "9876500001" }),
    });
    assert.equal(r1.status, 201);
    assert.equal((await r1.json()).emailSent, false);
    a.close();

    const b = createApp(db, { ...cfg, appUrl: undefined }, { mailer }).listen(0);
    const r2 = await fetch(`http://localhost:${(b.address() as AddressInfo).port}/api/auth/register`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Gus", email: "gus@test.local", password: "password123", phone: "9876500002" }),
    });
    assert.equal(r2.status, 201);
    assert.equal((await r2.json()).emailSent, false, "no APP_URL means no links can be built");
    b.close();
  } finally { autoVerify = true; }
});

test("phone numbers: required at sign-up, cleaned up, editable, and verified by the team", async () => {
  assert.equal((await call("POST", "/auth/register", { name: "Hal", email: "hal@test.local", password: "password123", phone: "12" })).status, 400);
  assert.equal((await call("POST", "/auth/register", { name: "Hal", email: "hal@test.local", password: "password123", phone: "" })).status, 400);
  const reg = await call("POST", "/auth/register", { name: "Hal", email: "hal@test.local", password: "password123", phone: "098765 44444" });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.user.phone, "919876544444");
  const jwt = reg.body.token, id = reg.body.user.id;
  const admin = (await call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token;

  // Only the team can mark a phone verified.
  assert.equal((await call("PATCH", `/admin/users/${id}/phone-verified`, { verified: true }, jwt)).status, 403);
  assert.equal((await call("PATCH", `/admin/users/${id}/phone-verified`, { verified: true }, admin)).status, 204);
  let me = (await call("GET", "/auth/me", undefined, jwt)).body;
  assert.equal(me.phoneVerified, true);

  // The same number keeps its tick; a different number is refused.
  assert.equal((await call("PATCH", "/auth/me", { phone: "+91 98765 44444" }, jwt)).body.phoneVerified, true);
  assert.equal((await call("PATCH", "/auth/me", { phone: "9123456789" }, jwt)).status, 403);
  assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.phone, "919876544444");
  assert.equal((await call("PATCH", "/auth/me", { phone: "nope" }, jwt)).status, 400);

  // The team sees the numbers.
  const users = (await call("GET", "/admin/users", undefined, admin)).body;
  assert.equal(users.find((u: any) => u.id === id).phone, "919876544444");
  assert.equal((await call("GET", "/admin/users", undefined, jwt)).status, 403);
  assert.equal((await call("PATCH", `/admin/users/${id}/email-verified`, { verified: false }, admin)).status, 204);
  assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.emailVerified, false);
  assert.equal((await call("PATCH", `/admin/users/${id}/email-verified`, { verified: true }, admin)).status, 204);

  // Accounts from before phone numbers were collected must add one before posting.
  await db.query("UPDATE users SET phone = '', phone_verified = true WHERE id = $1", [id]);
  assert.equal((await call("POST", "/plots", plot, jwt)).status, 400);
  await call("PATCH", "/auth/me", { phone: "9123456789" }, jwt);
  await call("PATCH", `/admin/users/${id}/phone-verified`, { verified: true }, admin);
  assert.equal((await call("POST", "/plots", plot, jwt)).status, 201);
});

test("db.transaction commits on success and rolls everything back when the callback throws", async () => {
  const t = await openDb(undefined, undefined);
  await t.exec("CREATE TABLE tx_check (n INT)");
  assert.equal(await t.transaction(async (tx) => { await tx.query("INSERT INTO tx_check VALUES (1)"); await tx.exec("INSERT INTO tx_check VALUES (2)"); return "done"; }), "done");
  await assert.rejects(t.transaction(async (tx) => {
    await tx.exec("DELETE FROM tx_check");
    await tx.query("INSERT INTO tx_check VALUES (3)");
    throw new Error("stop");
  }), /stop/);
  assert.deepEqual((await t.query("SELECT n FROM tx_check ORDER BY n")).rows.map((r) => r.n), [1, 2], "the delete and insert were rolled back");
  await t.close();
});

test("R4.2 the baseline runs on a database the old script built: old accounts stay verified, and a second run applies nothing", async () => {
  // Rebuild the old users table, add a user, then run the migrations as a deployment would.
  const old = await openDb(undefined, undefined);
  await old.exec(`CREATE TABLE users (id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await old.query("INSERT INTO users (email, name, password_hash) VALUES ('old@test.local', 'Old', 'x')");
  assert.deepEqual((await migrate(old)).applied, readMigrations().map((m) => m.name), "every migration, in order");
  assert.deepEqual((await migrate(old)).applied, [], "a second run applies nothing");
  assert.equal((await old.query("SELECT email_verified FROM users")).rows[0].email_verified, true);
  await old.query("INSERT INTO users (email, name, password_hash) VALUES ('new@test.local', 'New', 'x')");
  assert.equal((await old.query("SELECT email_verified FROM users WHERE email = 'new@test.local'")).rows[0].email_verified, false);
  await old.close();
});

// ---- Phone verification on WhatsApp ----
import { createHmac } from "node:crypto";

const sign = (raw: string) => "sha256=" + createHmac("sha256", "app-secret").update(raw).digest("hex");
async function webhook(messages: { from: string; text: string }[], opts: { signature?: string } = {}) {
  const raw = JSON.stringify({ entry: [{ changes: [{ value: { messages: messages.map((m) => ({ from: m.from, type: "text", text: { body: m.text } })) } }] }] });
  const res = await fetch(`${base}/whatsapp/webhook`, {
    method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": opts.signature ?? sign(raw) }, body: raw,
  });
  return res.status;
}

test("WhatsApp verification: code request, signed webhook, sender must match, manual fallback", async () => {
  const reg = await call("POST", "/auth/register", { name: "Wes", email: "wes@test.local", password: "password123", phone: "98765 11111" });
  const jwt = reg.body.token, id = reg.body.user.id;
  await db.query("UPDATE users SET phone_verified = false WHERE id = $1", [id]); // sign-up helper pre-verifies
  const admin = (await call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token;
  assert.equal((await call("POST", "/auth/phone/whatsapp-code", undefined)).status, 401);

  // Asking for a code gives a link that opens WhatsApp to our business number with the code filled in.
  const first = await call("POST", "/auth/phone/whatsapp-code", undefined, jwt);
  assert.equal(first.status, 200);
  assert.match(first.body.code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.ok(first.body.link.startsWith("https://wa.me/919000000000?text="));
  assert.ok(decodeURIComponent(first.body.link).includes(first.body.code));
  assert.equal((await call("POST", "/auth/phone/whatsapp-code", undefined, jwt)).body.code, first.body.code, "the same code is reused while it is valid");
  const code: string = first.body.code;

  // The team sees who is waiting.
  const pending = (await call("GET", "/admin/phone-verifications", undefined, admin)).body;
  assert.equal(pending.find((p: any) => p.userId === id).code, code);
  assert.equal((await call("GET", "/admin/phone-verifications", undefined, jwt)).status, 403);

  // Webhook handshake and signature.
  assert.equal((await fetch(`${base}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345`)).status, 200);
  assert.equal(await (await fetch(`${base}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345`)).text(), "12345");
  assert.equal((await fetch(`${base}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`)).status, 403);
  assert.equal(await webhook([{ from: "919876511111", text: code }], { signature: "sha256=" + "0".repeat(64) }), 403, "unsigned or badly signed messages are ignored");
  assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.phoneVerified, false);

  // The code sent from someone else's number proves nothing.
  assert.equal(await webhook([{ from: "919999999999", text: `Verify my PropSara phone. Code: ${code}` }]), 200);
  assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.phoneVerified, false);
  // A wrong code from the right number proves nothing either.
  assert.equal(await webhook([{ from: "919876511111", text: "Code: ZZZZZZZZ" }]), 200);
  assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.phoneVerified, false);

  // The right code from the right number verifies it, even with extra words and lower case.
  assert.equal(await webhook([{ from: "919876511111", text: `verify my propsara phone. code: ${code.toLowerCase()} thanks` }]), 200);
  assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.phoneVerified, true);
  assert.equal((await db.query("SELECT 1 FROM phone_verifications WHERE user_id = $1", [id])).rows.length, 0, "a used code is deleted");
  assert.equal((await call("POST", "/auth/phone/whatsapp-code", undefined, jwt)).status, 400, "already verified");
  assert.equal((await call("GET", "/admin/phone-verifications", undefined, admin)).body.some((p: any) => p.userId === id), false);

  // A set number can't be changed by the user.
  assert.equal((await call("PATCH", "/auth/me", { phone: "9811122233" }, jwt)).status, 403);
  // If the team changes it, the tick and any pending code go. (Simulated here by clearing the number.)
  await db.query("UPDATE users SET phone = '' WHERE id = $1", [id]);
  await call("PATCH", "/auth/me", { phone: "9811122233" }, jwt);
  assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.phoneVerified, false);
  const second = await call("POST", "/auth/phone/whatsapp-code", undefined, jwt);
  assert.notEqual(second.body.code, code);
  await db.query("UPDATE users SET phone = '' WHERE id = $1", [id]);
  await call("PATCH", "/auth/me", { phone: "9811122244" }, jwt);
  assert.equal((await db.query("SELECT 1 FROM phone_verifications WHERE user_id = $1", [id])).rows.length, 0, "pending code for the old number is dropped");

  // Expired codes are ignored.
  const third = await call("POST", "/auth/phone/whatsapp-code", undefined, jwt);
  await db.query("UPDATE phone_verifications SET expires_at = now() - interval '1 minute' WHERE user_id = $1", [id]);
  assert.equal(await webhook([{ from: "919811122244", text: third.body.code }]), 200);
  assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.phoneVerified, false);

  // Manual fallback: the team confirms after seeing the message in the business inbox.
  const fourth = await call("POST", "/auth/phone/whatsapp-code", undefined, jwt);
  assert.ok(fourth.body.code);
  assert.equal((await call("PATCH", `/admin/users/${id}/phone-verified`, { verified: true }, admin)).status, 204);
  assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.phoneVerified, true);
  assert.equal((await db.query("SELECT 1 FROM phone_verifications WHERE user_id = $1", [id])).rows.length, 0);
});

test("WhatsApp verification is off until a business number is set, and can gate posting", async () => {
  // No business number: asking for a code explains that the team will verify instead.
  const plain = createApp(db, { ...cfg, whatsappNumber: undefined, whatsappAppSecret: undefined, whatsappVerifyToken: undefined }, { mailer }).listen(0);
  const pb = `http://localhost:${(plain.address() as AddressInfo).port}/api`;
  const reg = await call("POST", "/auth/register", { name: "Ivy", email: "ivy@test.local", password: "password123", phone: "9876522222" });
  const jwt = reg.body.token;
  await db.query("UPDATE users SET phone_verified = false WHERE id = $1", [reg.body.user.id]);
  assert.equal((await fetch(`${pb}/auth/phone/whatsapp-code`, { method: "POST", headers: { authorization: `Bearer ${jwt}` } })).status, 503);
  assert.equal((await fetch(`${pb}/whatsapp/webhook`, { method: "POST", body: "{}" })).status, 404, "webhook is off without an app secret");
  plain.close();

  // With REQUIRE_PHONE_VERIFIED on, posting needs a verified phone (admins are exempt).
  const strict = createApp(db, { ...cfg, requirePhoneVerified: true }, { mailer }).listen(0);
  const sb = `http://localhost:${(strict.address() as AddressInfo).port}/api`;
  const post = (token: string) => fetch(`${sb}/plots`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(plot) });
  assert.equal((await post(jwt)).status, 403);
  await db.query("UPDATE users SET phone_verified = true WHERE email = 'ivy@test.local'");
  assert.equal((await post(jwt)).status, 201);
  const admin = (await call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token;
  assert.equal((await post(admin)).status, 201);
  strict.close();
});

test("phone is the sign-in and must be verified; email is optional and never a substitute", async () => {
  autoVerify = false;
  try {
    // Sign up with a phone only. No email is needed.
    const reg = await call("POST", "/auth/register", { name: "Jo", password: "password123", phone: "98765 33333" });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.user.email, "");
    assert.equal(reg.body.emailSent, false);
    const jwt = reg.body.token, id = reg.body.user.id;
    assert.equal((await call("POST", "/auth/register", { name: "Jo2", email: "", password: "password123", phone: "+91 98765 33333" })).status, 409, "one account per number");

    // Sign in with the number in any format, or with an email once one is added.
    assert.equal((await call("POST", "/auth/login", { login: "+91 98765-33333", password: "password123" })).status, 200);
    assert.equal((await call("POST", "/auth/login", { login: "9876533333", password: "wrong" })).status, 401);
    assert.equal((await call("POST", "/auth/login", { login: "9876500000", password: "password123" })).status, 401);

    // Not verified: cannot post.
    assert.equal((await call("POST", "/plots", plot, jwt)).status, 403, "phone not verified");
    assert.match((await call("POST", "/plots", plot, jwt)).body.error, /mobile number on WhatsApp/);
    assert.equal((await call("POST", "/auth/resend-verification", undefined, jwt)).status, 400, "no email to verify");

    // Add an email. It is sent a link, can be used to sign in, but does not unlock posting.
    outbox.length = 0;
    const withEmail = await call("PATCH", "/auth/me", { email: "Jo@Test.local" }, jwt);
    assert.equal(withEmail.body.email, "jo@test.local");
    assert.equal(withEmail.body.emailVerified, false);
    assert.equal(outbox.length, 1);
    assert.equal((await call("POST", "/auth/verify-email", { token: tokenFrom(outbox[0]) })).body.user.emailVerified, true);
    assert.equal((await call("POST", "/auth/login", { login: "jo@test.local", password: "password123" })).status, 200);
    assert.equal((await call("POST", "/plots", plot, jwt)).status, 403, "a verified email is not enough");
    assert.equal((await call("PATCH", "/auth/me", { email: "admin@x.local" }, jwt)).status, 200);
    await call("PATCH", "/auth/me", { email: "jo@test.local" }, jwt);

    // Verifying the phone on WhatsApp unlocks posting and saved searches.
    const code = (await call("POST", "/auth/phone/whatsapp-code", undefined, jwt)).body.code;
    assert.equal(await webhook([{ from: "919876533333", text: code }]), 200);
    assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.phoneVerified, true);
    assert.equal((await call("POST", "/plots", plot, jwt)).status, 201);
    assert.equal((await call("POST", "/saved-searches", { name: "Mine", phone: "9876533333", query: {} }, jwt)).status, 201);

    // Changing the email resets only the email tick. Removing it is allowed.
    const changed = await call("PATCH", "/auth/me", { email: "jo2@test.local" }, jwt);
    assert.equal(changed.body.emailVerified, false);
    assert.equal(changed.body.phoneVerified, true);
    assert.equal((await call("PATCH", "/auth/me", { email: "" }, jwt)).body.email, "");
    // Another account's number or email cannot be taken.
    const other = (await call("POST", "/auth/register", { name: "Kim", password: "password123" })).body.token;
    assert.equal((await call("PATCH", "/auth/me", { phone: "98765 33333" }, other)).status, 403, "a set number cannot be changed");
    const otherId = (await call("GET", "/auth/me", undefined, other)).body.id;
    await db.query("UPDATE users SET phone = '' WHERE id = $1", [otherId]);
    assert.equal((await call("PATCH", "/auth/me", { phone: "98765 33333" }, other)).status, 409);
    assert.equal(id > 0, true);
  } finally { autoVerify = true; }
});

// ---- Price check, price history, price-drop alerts, duplicate codes and compare ----
const adminToken = async () => (await call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token as string;
const mk = (over: Record<string, unknown>) => ({ ...basePlot, ...over });

test("fair price compares with similar listings, and needs enough of them", async () => {
  const admin = await adminToken();
  const ids: number[] = [];
  for (const [i, price] of [20000, 21000, 22000, 23000, 24000, 25000].entries()) {
    ids.push((await call("POST", "/plots", mk({ village: "Fairville", title: `Fair ${i}`, pricePerSqYd: price }), admin)).body.id);
  }
  const detail = async (id: number) => (await call("GET", `/plots/${id}`)).body;
  const low = (await detail(ids[0])).fairPrice;
  assert.equal(low.label, "below");
  assert.equal(low.medianPerSqYd, 22500);
  assert.equal(low.diffPct, -11);
  assert.equal(low.comps, 6);
  assert.equal(low.basis, "residential plots in Fairville");
  assert.equal((await detail(ids[5])).fairPrice.label, "above");
  assert.equal((await detail(ids[2])).fairPrice.label, "near");

  // A commercial plot has too few commercial comparisons, so it is compared with the whole village.
  const com = (await call("POST", "/plots", mk({ village: "Fairville", type: "Commercial", title: "Fair commercial", pricePerSqYd: 22500 }), admin)).body;
  assert.equal((await detail(com.id)).fairPrice.basis, "plots in Fairville");

  // Too few listings: no comparison is shown at all.
  const tiny = [];
  for (let i = 0; i < 3; i++) tiny.push((await call("POST", "/plots", mk({ village: "Tinyville", title: `Tiny ${i}` }), admin)).body.id);
  assert.equal((await detail(tiny[0])).fairPrice, null);

  // Lists carry it too.
  const listed = (await call("GET", "/plots?village=Fairville&limit=50")).body.items;
  assert.ok(listed.every((p: any) => p.fairPrice && typeof p.fairPrice.diffPct === "number"));
});

test("price history, recent drops and drop alerts", async () => {
  const admin = await adminToken();
  const user = (await call("POST", "/auth/register", { name: "Dev", email: "dev@test.local", password: "password123" })).body.token;
  assert.equal((await call("POST", "/saved-searches", { name: "Dropville plots", phone: "9876544444", query: { village: "Dropville" } }, user)).status, 201);

  const created = (await call("POST", "/plots", mk({ village: "Dropville", title: "Drop plot", pricePerSqYd: 30000 }), admin)).body;
  let d = (await call("GET", `/plots/${created.id}`)).body;
  assert.equal(d.priceHistory.length, 1);
  assert.equal(d.priceHistory[0].totalPrice, 3_000_000);
  assert.equal(d.priceDrop, null);
  const alertsFor = async () => (await call("GET", "/admin/alerts", undefined, admin)).body.filter((a: any) => a.searchName === "Dropville plots");
  assert.deepEqual((await alertsFor()).map((a: any) => a.kind), ["new"]);

  // A reduction is recorded, shown as a drop, and alerts the matching saved search.
  const edit = (pricePerSqYd: number, sizeSqYd = 100) => call("PUT", `/plots/${created.id}`, mk({ village: "Dropville", title: "Drop plot", pricePerSqYd, sizeSqYd }), admin);
  assert.equal((await edit(27000)).status, 200);
  d = (await call("GET", `/plots/${created.id}`)).body;
  assert.equal(d.priceHistory.length, 2);
  assert.deepEqual([d.priceDrop.fromPerSqYd, d.priceDrop.toPerSqYd, d.priceDrop.pct], [30000, 27000, 10]);
  assert.equal((await call("GET", "/plots?village=Dropville")).body.items[0].priceDrop.pct, 10);
  let alerts = await alertsFor();
  assert.deepEqual(alerts.map((a: any) => a.kind).sort(), ["drop", "new"]);
  assert.match(alerts.find((a: any) => a.kind === "drop").note, /dropped 10%/);

  // Saving again with the same price changes nothing and does not alert twice.
  await edit(27000);
  assert.equal((await call("GET", `/plots/${created.id}`)).body.priceHistory.length, 2);
  assert.equal((await alertsFor()).length, 2);

  // An increase removes the drop badge and makes no alert.
  await edit(29000);
  assert.equal((await call("GET", `/plots/${created.id}`)).body.priceDrop, null);
  assert.equal((await alertsFor()).length, 2);

  // A second drop alerts again.
  await edit(26100);
  d = (await call("GET", `/plots/${created.id}`)).body;
  assert.equal(d.priceDrop.pct, 10);
  assert.equal((await alertsFor()).filter((a: any) => a.kind === "drop").length, 2);

  // A size change alone is recorded, but it is not a new price drop.
  await edit(26100, 120);
  d = (await call("GET", `/plots/${created.id}`)).body;
  assert.equal(d.priceHistory.at(-1).sizeSqYd, 120);
  assert.equal(d.priceDrop.fromPerSqYd, 29000, "the earlier cut still stands; the size change is not a new drop");
  assert.equal((await alertsFor()).filter((x: any) => x.kind === "drop").length, 2, "and no extra alert is sent");

  // Old drops stop showing after 30 days.
  await edit(20000, 120);
  assert.ok((await call("GET", `/plots/${created.id}`)).body.priceDrop);
  await db.query("UPDATE plot_price_history SET recorded_at = now() - interval '40 days' WHERE plot_id = $1", [created.id]);
  assert.equal((await call("GET", `/plots/${created.id}`)).body.priceDrop, null);
});

test("the same plot code cannot be listed twice", async () => {
  const admin = await adminToken();
  const user = (await call("POST", "/auth/register", { name: "Zed", email: "zed@test.local", password: "password123" })).body.token;
  const first = (await call("POST", "/plots", mk({ plotCode: "DUP-1234-AA", title: "First" }), admin)).body;
  const dup = await call("POST", "/plots", mk({ plotCode: "dup-1234-aa", title: "Second" }), user);
  assert.equal(dup.status, 409);
  assert.match(dup.body.error, /already exists/);

  // A rejected listing frees the code.
  await call("PATCH", `/admin/plots/${first.id}/status`, { status: "rejected" }, admin);
  const mine = await call("POST", "/plots", mk({ plotCode: "DUP-1234-AA", title: "Second" }), user);
  assert.equal(mine.status, 201);

  // Editing keeps your own code, but cannot take someone else's.
  assert.equal((await call("PUT", `/plots/${mine.body.id}`, mk({ plotCode: "DUP-1234-AA", title: "Second edited" }), user)).status, 200);
  const other = (await call("POST", "/plots", mk({ plotCode: "OTHER-5678-BB", title: "Other" }), admin)).body;
  assert.equal((await call("PUT", `/plots/${mine.body.id}`, mk({ plotCode: "OTHER-5678-BB", title: "Taken" }), user)).status, 409);
  assert.equal((await call("GET", `/plots/${other.id}`)).status, 200);
});

test("compare returns live plots in the order asked for, with a limit of four", async () => {
  const admin = await adminToken();
  const a = (await call("POST", "/plots", mk({ title: "Cmp A", village: "Cmpville" }), admin)).body.id;
  const b = (await call("POST", "/plots", mk({ title: "Cmp B", village: "Cmpville" }), admin)).body.id;
  const user = (await call("POST", "/auth/register", { name: "Cy", email: "cy@test.local", password: "password123" })).body.token;
  const pending = (await call("POST", "/plots", mk({ title: "Cmp pending", village: "Cmpville" }), user)).body.id;

  const r = await call("GET", `/plots/compare?ids=${b},${a},${pending}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.map((p: any) => p.title), ["Cmp B", "Cmp A"], "pending plots are left out, order is kept");
  assert.ok("fairPrice" in r.body[0] && "priceDrop" in r.body[0]);
  assert.equal((await call("GET", `/plots/compare?ids=${a},${a},${b}`)).body.length, 2, "repeats are ignored");
  assert.equal((await call("GET", "/plots/compare?ids=1,2,3,4,5")).status, 400);
  assert.equal((await call("GET", "/plots/compare?ids=abc")).status, 400);
  assert.equal((await call("GET", "/plots/compare")).status, 400);
});

test("admins see who posted a listing; nobody else does", async () => {
  const admin = await adminToken();
  const owner = await call("POST", "/auth/register", { name: "Pooja", email: "pooja@test.local", password: "password123", phone: "98765 77777" });
  const made = await call("POST", "/plots", mk({ title: "Poster plot", plotCode: "" }), owner.body.token);
  assert.equal(made.status, 201);
  const id = made.body.id;

  const list = (await call("GET", "/admin/plots?status=pending", undefined, admin)).body.find((x: any) => x.id === id);
  assert.equal(list.poster.name, "Pooja");
  assert.equal(list.poster.phone, "919876577777");
  assert.equal(list.poster.email, "pooja@test.local");
  assert.equal(list.poster.phoneVerified, true);
  assert.equal(list.poster.listings >= 1, true);
  assert.equal("password_hash" in list.poster, false);

  assert.equal((await call("GET", `/plots/${id}`, undefined, admin)).body.poster.phone, "919876577777");
  // The poster's own view, other users and the public never get these details.
  assert.equal("poster" in (await call("GET", `/plots/${id}`, undefined, owner.body.token)).body, false);
  await call("PATCH", `/admin/plots/${id}/status`, { status: "approved" }, admin);
  assert.equal("poster" in (await call("GET", `/plots/${id}`)).body, false);
  assert.equal("poster" in (await call("GET", "/plots")).body.items.find((x: any) => x.id === id), false);
});

test("a private plot number is hidden from buyers but not from the owner or admins", async () => {
  const admin = await adminToken();
  const owner = (await call("POST", "/auth/register", { name: "Hari", email: "hari@test.local", password: "password123" })).body.token;
  const made = await call("POST", "/plots", mk({ title: "Private plot", village: "Privville", plotCode: "11-111-1111-11-P11", hidePlotCode: true }), owner);
  assert.equal(made.status, 201);
  assert.equal(made.body.hidePlotCode, true);
  const id = made.body.id;
  await call("PATCH", `/admin/plots/${id}/status`, { status: "approved" }, admin);

  const hidden = (b: any) => b.plotCode === "" && b.plotCodeHidden === true && b.hidePlotCode === true;
  // Everyone else: no number anywhere.
  assert.equal(hidden((await call("GET", `/plots/${id}`)).body), true);
  assert.equal(hidden((await call("GET", "/plots?village=Privville")).body.items[0]), true);
  assert.equal(hidden((await call("GET", `/plots/compare?ids=${id}`)).body[0]), true);
  const other = (await call("POST", "/auth/register", { name: "Ina", email: "ina@test.local", password: "password123" })).body.token;
  assert.equal(hidden((await call("GET", `/plots/${id}`, undefined, other)).body), true);
  assert.equal(JSON.stringify((await call("GET", "/plots")).body).includes("11-111-1111-11-P11"), false, "the number is nowhere in the public list");
  assert.equal((await call("GET", "/plot-code/11-111-1111-11-P11")).status, 404, "searching by the number does not reveal the listing");

  // The owner and admins still see it.
  assert.equal((await call("GET", `/plots/${id}`, undefined, owner)).body.plotCode, "11-111-1111-11-P11");
  assert.equal((await call("GET", `/plots/${id}`, undefined, admin)).body.plotCode, "11-111-1111-11-P11");
  assert.equal((await call("GET", "/my/plots", undefined, owner)).body.find((x: any) => x.id === id).plotCode, "11-111-1111-11-P11");

  // Turning it off makes the number public again, and it can be looked up.
  const edit = await call("PUT", `/plots/${id}`, mk({ title: "Private plot", village: "Privville", plotCode: "11-111-1111-11-P11", hidePlotCode: false }), owner);
  assert.equal(edit.status, 200);
  await call("PATCH", `/admin/plots/${id}/status`, { status: "approved" }, admin);
  assert.equal((await call("GET", `/plots/${id}`)).body.plotCode, "11-111-1111-11-P11");
});

test("a plot with a plot number is CRDA approved by default", async () => {
  const admin = await adminToken();
  const withCode = (await call("POST", "/plots", mk({ title: "Coded", plotCode: "22-222-2222-22-C22", approvalAuthority: "" }), admin)).body;
  assert.equal(withCode.approvalAuthority, "CRDA");
  assert.equal((await call("GET", `/plots/${withCode.id}`)).body.approvalAuthority, "CRDA");
  const none = (await call("POST", "/plots", mk({ title: "No code", plotCode: "", approvalAuthority: "" }), admin)).body;
  assert.equal(none.approvalAuthority, "");
  // An explicit choice is respected, and a private number still counts as CRDA approved for buyers.
  const dtcp = (await call("POST", "/plots", mk({ title: "DTCP", plotCode: "33-333-3333-33-C33", approvalAuthority: "DTCP" }), admin)).body;
  assert.equal(dtcp.approvalAuthority, "DTCP");
  const hid = (await call("POST", "/plots", mk({ title: "Hid", plotCode: "44-444-4444-44-C44", hidePlotCode: true }), admin)).body;
  const seen = (await call("GET", `/plots/${hid.id}`)).body;
  assert.equal(seen.plotCode, "");
  assert.equal(seen.approvalAuthority, "CRDA");
});

test("sign-up asks dealer or owner: dealer by default, changeable later", async () => {
  const dflt = await call("POST", "/auth/register", { name: "Dev", password: "password123" });
  assert.equal(dflt.body.user.accountType, "dealer", "everyone starts as a dealer");
  const owner = await call("POST", "/auth/register", { name: "Olga", password: "password123", accountType: "owner" });
  assert.equal(owner.body.user.accountType, "owner");
  assert.equal((await call("POST", "/auth/register", { name: "Bad", password: "password123", accountType: "agent" })).status, 400);

  // Change it later; other settings stay as they were.
  const jwt = dflt.body.token;
  const before = (await call("GET", "/auth/me", undefined, jwt)).body;
  const changed = await call("PATCH", "/auth/me", { accountType: "owner" }, jwt);
  assert.equal(changed.status, 200);
  assert.equal(changed.body.accountType, "owner");
  assert.equal(changed.body.phone, before.phone);
  assert.equal(changed.body.phoneVerified, before.phoneVerified, "changing the type does not touch verification");
  assert.equal((await call("GET", "/auth/me", undefined, jwt)).body.accountType, "owner");
  assert.equal((await call("PATCH", "/auth/me", { accountType: "agent" }, jwt)).status, 400);
  assert.equal((await call("POST", "/auth/login", { login: before.phone, password: "password123" })).body.user.accountType, "owner");

  // Admins see it next to each person.
  const admin = await adminToken();
  assert.equal((await call("GET", "/admin/users", undefined, admin)).body.find((u: any) => u.id === dflt.body.user.id).accountType, "owner");
});

test("the time a person agreed to be contacted is kept", async () => {
  await call("POST", "/enquiries", { name: "Cora", phone: "98765 00099", message: "Hi", consent: true });
  assert.equal((await db.query("SELECT consent_at FROM enquiries WHERE name = 'Cora'")).rows[0].consent_at != null, true);
});

test("dealers hide the plot number by default, owners and admins show it, and an explicit choice wins", async () => {
  const admin = await adminToken();
  const dealer = (await call("POST", "/auth/register", { name: "Dina", password: "password123", accountType: "dealer" })).body.token;
  const owner = (await call("POST", "/auth/register", { name: "Omar2", password: "password123", accountType: "owner" })).body.token;
  const code = (n: string) => `55-555-${n}-55-D55`;

  const d1 = (await call("POST", "/plots", mk({ title: "Dealer default", plotCode: code("1001") }), dealer)).body;
  assert.equal(d1.hidePlotCode, true, "dealer: hidden unless they choose to show it");
  const d2 = (await call("POST", "/plots", mk({ title: "Dealer shows", plotCode: code("1002"), hidePlotCode: false }), dealer)).body;
  assert.equal(d2.hidePlotCode, false);
  const o1 = (await call("POST", "/plots", mk({ title: "Owner default", plotCode: code("1003") }), owner)).body;
  assert.equal(o1.hidePlotCode, false, "owner: shown by default");
  const o2 = (await call("POST", "/plots", mk({ title: "Owner hides", plotCode: code("1004"), hidePlotCode: true }), owner)).body;
  assert.equal(o2.hidePlotCode, true);
  const a1 = (await call("POST", "/plots", mk({ title: "Admin default", plotCode: code("1005") }), admin)).body;
  assert.equal(a1.hidePlotCode, false, "team posts show the number");

  // Editing without saying anything keeps the earlier choice.
  const kept = await call("PUT", `/plots/${d1.id}`, mk({ title: "Dealer default", plotCode: code("1001") }), dealer);
  assert.equal(kept.body.hidePlotCode, true);
  const shown = await call("PUT", `/plots/${d1.id}`, mk({ title: "Dealer default", plotCode: code("1001"), hidePlotCode: false }), dealer);
  assert.equal(shown.body.hidePlotCode, false);
});

test("a buyer who views a seller's number becomes a lead; a written enquiry replaces it", async () => {
  const admin = await adminToken();
  const seller = await call("POST", "/auth/register", { name: "Lead Seller", password: "password123", phone: "98765 66701" });
  const buyer = await call("POST", "/auth/register", { name: "Lead Buyer", password: "password123", phone: "98765 66702" });
  const sp = (await call("POST", "/plots", mk({ title: "Lead plot", plotCode: "" }), seller.body.token)).body;
  await call("PATCH", `/admin/plots/${sp.id}/status`, { status: "approved" }, admin);
  const inbox = async () => (await call("GET", "/my/enquiries", undefined, seller.body.token)).body;

  await call("GET", `/plots/${sp.id}`); // signed out: nothing recorded
  await call("GET", `/plots/${sp.id}`, undefined, seller.body.token); // the owner: nothing recorded
  assert.equal((await inbox()).length, 0);

  assert.ok((await call("GET", `/plots/${sp.id}`, undefined, buyer.body.token)).body.contact.phone);
  await call("GET", `/plots/${sp.id}`, undefined, buyer.body.token); // again: still one lead
  let leads = await inbox();
  assert.equal(leads.length, 1);
  assert.deepEqual([leads[0].source, leads[0].name, leads[0].phone, leads[0].message], ["view", "Lead Buyer", buyer.body.user.phone, ""]);
  assert.equal((await call("PATCH", `/my/enquiries/${leads[0].id}`, { status: "contacted", note: "Called" }, seller.body.token)).status, 200);

  // The buyer then writes a message with the same number: one entry, now a normal enquiry.
  assert.equal((await call("POST", "/enquiries", { plotId: sp.id, name: "Lead Buyer", phone: buyer.body.user.phone, message: "Corner plot?", consent: true })).status, 201);
  leads = await inbox();
  assert.deepEqual(leads.map((l: any) => [l.source, l.message]), [["enquiry", "Corner plot?"]]);
});

test("an enquiry about a plot goes to the dealer or owner who posted it", async () => {
  const admin = await adminToken();
  const seller = await call("POST", "/auth/register", { name: "Sela", email: "sela@test.local", password: "password123", phone: "98765 66601" });
  const noMail = await call("POST", "/auth/register", { name: "Nomi", password: "password123", phone: "98765 66602" });
  const teamPlot = (await call("POST", "/plots", mk({ title: "Team plot", plotCode: "" }), admin)).body;
  const sellerPlot = (await call("POST", "/plots", mk({ title: "Sela plot", plotCode: "" }), seller.body.token)).body;
  const noMailPlot = (await call("POST", "/plots", mk({ title: "Nomi plot", plotCode: "" }), noMail.body.token)).body;
  for (const p of [sellerPlot, noMailPlot]) await call("PATCH", `/admin/plots/${p.id}/status`, { status: "approved" }, admin);
  const ask = (plotId: number, name: string) => call("POST", "/enquiries", { plotId, name, phone: "98765 43210", message: "Is it available?", consent: true });

  // The seller's plot: emailed to the seller (verified address), not to the PropSara team.
  outbox.length = 0;
  assert.equal((await ask(sellerPlot.id, "Buyer One")).status, 201);
  assert.deepEqual(outbox.map((m) => m.to), ["sela@test.local"]);
  assert.match(outbox[0].subject, /^New enquiry on your plot: Buyer One/);

  // A seller with no email still gets it in their account, and nobody else is emailed.
  outbox.length = 0;
  assert.equal((await ask(noMailPlot.id, "Buyer Two")).status, 201);
  assert.equal(outbox.length, 0);

  // A team-added plot goes to the PropSara team.
  outbox.length = 0;
  await call("POST", "/enquiries", { plotId: teamPlot.id, name: "Buyer Three", phone: "98765 43210", consent: true });
  assert.deepEqual(outbox.map((m) => m.to), ["sales@test.local"]);

  // Each seller sees only the enquiries on their own plots.
  const mineSela = (await call("GET", "/my/enquiries", undefined, seller.body.token)).body;
  assert.deepEqual(mineSela.map((e: any) => e.name), ["Buyer One"]);
  assert.equal(mineSela[0].plotTitle, "Sela plot");
  assert.deepEqual((await call("GET", "/my/enquiries", undefined, noMail.body.token)).body.map((e: any) => e.name), ["Buyer Two"]);
  assert.equal((await call("GET", "/my/enquiries")).status, 401);

  // Follow-up: the seller sets a status and a note; nobody else can.
  const enqId = mineSela[0].id;
  assert.equal(mineSela[0].status, "new");
  const upd = await call("PATCH", `/my/enquiries/${enqId}`, { status: "visit", note: "Coming Sunday" }, seller.body.token);
  assert.deepEqual([upd.body.status, upd.body.note], ["visit", "Coming Sunday"]);
  assert.equal((await call("PATCH", `/my/enquiries/${enqId}`, { status: "closed" }, noMail.body.token)).status, 404, "not their enquiry");
  assert.equal((await call("PATCH", `/my/enquiries/${enqId}`, { status: "bogus" }, seller.body.token)).status, 400);
  assert.equal((await call("GET", "/my/enquiries", undefined, seller.body.token)).body[0].status, "visit");

  // A seller's number is shown to everyone, signed in or not.
  await db.query("UPDATE users SET phone_verified = true WHERE id = $1", [seller.body.user.id]);
  const anon = (await call("GET", `/plots/${sellerPlot.id}`)).body.contact;
  assert.equal(anon.phone, seller.body.user.phone);
  assert.equal((await call("GET", `/plots/${sellerPlot.id}`, undefined, noMail.body.token)).body.contact.phone, seller.body.user.phone);

  // The seller's public page: live plots only, no contact details.
  const page = (await call("GET", `/sellers/${seller.body.user.id}`)).body;
  assert.equal(page.name, seller.body.user.name);
  assert.equal(page.plots.some((x: any) => x.id === sellerPlot.id), true);
  assert.equal(JSON.stringify(page).includes(seller.body.user.phone), false);
  assert.equal((await call("GET", "/sellers/999999")).status, 404);
  assert.equal((await call("GET", "/push/key")).body.enabled, false);
  // Views count buyers, not the owner.
  await call("GET", `/plots/${sellerPlot.id}`); await call("GET", `/plots/${sellerPlot.id}`, undefined, seller.body.token);
  await new Promise((r) => setTimeout(r, 50));
  const mineNow = (await call("GET", "/my/plots", undefined, seller.body.token)).body.find((x: any) => x.id === sellerPlot.id);
  assert.ok(mineNow.views >= 1 && mineNow.enquiryCount >= 1);
  assert.equal(typeof (await call("GET", "/meta")).body.sellers, "number");
  // Bots are turned away, and a deep page number is refused.
  const botApp = createApp(db, { ...cfg, rateLimit: true }, { mailer });
  const bs = await new Promise<import("node:http").Server>((ok) => { const x = botApp.listen(0, () => ok(x)); });
  const bb = `http://127.0.0.1:${(bs.address() as any).port}/api`;
  assert.equal((await fetch(`${bb}/plots`, { headers: { "user-agent": "Mozilla/5.0 (compatible; GPTBot/1.0)" } })).status, 403);
  assert.equal((await fetch(`${bb}/plots`, { headers: { "user-agent": "python-requests/2.31" } })).status, 403);
  assert.equal((await fetch(`${bb}/plots`, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/126 Safari/537.36" } })).status, 200);
  assert.equal((await fetch(`${bb}/health`, { headers: { "user-agent": "curl/8" } })).status, 200);
  bs.close(); bs.closeAllConnections();
  assert.equal((await call("GET", "/plots?page=500")).status, 400);
  // The admin dashboard still lists everything.
  const all = (await call("GET", "/admin/enquiries", undefined, admin)).body.map((e: any) => e.name);
  for (const n of ["Buyer One", "Buyer Two", "Buyer Three"]) assert.equal(all.includes(n), true);
});

test("deleting an account removes the person's data and needs their password", async () => {
  const me = (await call("POST", "/auth/register", { name: "Leaver One", email: "leaver@test.local", password: "password-123", phone: "9111100001" })).body;
  const other = (await call("POST", "/auth/register", { name: "Stayer Two", email: "stayer@test.local", password: "password-123", phone: "9111100002" })).body;
  const mine = (await call("POST", "/plots", { ...basePlot, title: "Leaver plot" }, me.token)).body;
  const theirs = (await call("POST", "/plots", { ...basePlot, title: "Stayer plot" }, other.token)).body;
  await call("POST", "/enquiries", { plotId: mine.id, name: "Buyer A", phone: "9222200001", message: "hello", consent: true });
  await call("POST", "/enquiries", { plotId: theirs.id, name: "Leaver One", phone: "9111100001", message: "hi", consent: true }, me.token);
  await call("POST", "/requirements", { name: "Leaver One", phone: "9111100001", requirement: "a plot", consent: true });

  assert.equal((await call("DELETE", "/auth/me", { password: "wrong-password" }, me.token)).status, 401);
  assert.equal((await call("DELETE", "/auth/me", {}, me.token)).status, 400);
  assert.equal((await call("DELETE", "/auth/me", { password: "password-123" })).status, 401); // not signed in

  assert.equal((await call("DELETE", "/auth/me", { password: "password-123" }, me.token)).status, 204);
  assert.equal((await db.query("SELECT 1 FROM users WHERE id = $1", [me.user.id])).rows.length, 0);
  assert.equal((await db.query("SELECT 1 FROM plots WHERE id = $1", [mine.id])).rows.length, 0);
  assert.equal((await db.query("SELECT 1 FROM enquiries WHERE plot_id = $1 OR user_id = $2", [mine.id, me.user.id])).rows.length, 0);
  assert.equal((await db.query("SELECT 1 FROM buyer_requirements WHERE phone LIKE '%9111100001'")).rows.length, 0);
  assert.equal((await call("GET", "/auth/me", undefined, me.token)).status, 401); // the old sign-in no longer works
  // Nobody else's data is touched.
  assert.equal((await db.query("SELECT 1 FROM users WHERE id = $1", [other.user.id])).rows.length, 1);
  assert.equal((await db.query("SELECT 1 FROM plots WHERE id = $1", [theirs.id])).rows.length, 1);

  const admin = (await call("POST", "/auth/login", { login: cfg.adminEmail, password: cfg.adminPassword })).body;
  assert.equal((await call("DELETE", "/auth/me", { password: cfg.adminPassword }, admin.token)).status, 403);
});

test("asking who is signed in does not count toward the sign-in limit; signing in does", async () => {
  const limited = createApp(db, { ...cfg, rateLimit: true }, { mailer });
  const ls = await new Promise<import("node:http").Server>((ok) => { const x = limited.listen(0, () => ok(x)); });
  const lb = `http://127.0.0.1:${(ls.address() as any).port}/api`;
  const browser = { "content-type": "application/json", "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/126 Safari/537.36" };
  const signIn = (password: string) => fetch(`${lb}/auth/login`, { method: "POST", headers: browser, body: JSON.stringify({ login: cfg.adminEmail, password }) });
  const me = (token: string) => fetch(`${lb}/auth/me`, { headers: { ...browser, authorization: `Bearer ${token}` } });
  try {
    const token = (await (await signIn(cfg.adminPassword!)).json()).token as string;
    // More checks than the sign-in limit allows in its 15 minutes: every page load makes one.
    for (let i = 0; i < 35; i++) assert.equal((await me(token)).status, 200, `check ${i + 1}`);
    // The checks used none of it: 29 more sign-in attempts are allowed, then they are refused.
    for (let i = 0; i < 29; i++) assert.equal((await signIn("wrong-password")).status, 401, `attempt ${i + 2}`);
    assert.equal((await signIn("wrong-password")).status, 429);
    assert.equal((await signIn(cfg.adminPassword!)).status, 429);
    // With sign-ins refused, a signed-in person can still be recognised.
    assert.equal((await me(token)).status, 200);
  } finally { ls.close(); ls.closeAllConnections(); }
});
