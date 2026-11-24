import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, migrate, type Db } from "./db.js";
import { createApp } from "./app.js";
import { distanceToPolygonM, snapshotFrame, warmApcrda } from "./apcrda.js";
import { seed } from "./seed.js";
import type { Config } from "./config.js";

// A fake of APCRDA's ArcGIS service. Never talks to the real one.
const REAL_LIKE = {
  attributes: {
    plot_code: "13-535-2974-11-C18", plot_code_old: "OLD-11", plot_no: 11, plot_categ: "C18", alloted_ex: 1000, polylength: 104.972766, polywidth: 85.713544,
    village: "Thullur", lpsvillage: "Thullur", sector: 119, colony: 535, block: 2974, township: 13,
    regcode_n: "13-119-535-2974-10-C18", regcode_e: "15.6 mtr Road", regcode_s: "13-119-535-2974-12-C18", regcode_w: "13-119-535-2974-3-C18",
    farmer_n: "MUST NOT LEAK", regcode: "SECRET-REG",
  },
  geometry: { rings: [[[80.4545, 16.5033], [80.4547, 16.5033], [80.4547, 16.5036], [80.4545, 16.5036], [80.4545, 16.5033]]] },
};
// ~150 m east of the plot
const ALLOTMENT = [[80.4560, 16.5033], [80.4565, 16.5033], [80.4565, 16.5036], [80.4560, 16.5036], [80.4560, 16.5033]];
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)]);

// Servers started by tests. They are all closed in after(), so a failing test can never keep the process alive.
const openServers: Server[] = [];
const track = (s: Server) => { openServers.push(s); return s; };
let upstream: Server, upstreamHits = 0, exportHits = 0, contextHits = 0, plotQuery: URLSearchParams;
let app: Server, base: string, db: Db;
const cfg: Config = {
  port: 0, pgliteDir: "", jwtSecret: "t", corsOrigin: "http://localhost", rateLimit: false, seedSamples: false,
  apcrdaLookup: true, apcrdaBase: "", production: false, requirePhoneVerified: false, appUrl: "http://site.test", adminEmail: "admin@test.local", adminPassword: "admin-pass-123", leadsEmail: "",
};

before(async () => {
  upstream = createServer((req, res) => {
    upstreamHits++;
    const u = new URL(req.url!, "http://x");
    if (u.pathname.endsWith("/export")) {
      exportHits++;
      res.setHeader("content-type", "image/png");
      return void res.end(PNG);
    }
    res.setHeader("content-type", "application/json");
    const q = u.searchParams;
    if (/\/[034]\/query$/.test(u.pathname)) contextHits++;
    if (u.pathname.endsWith("/0/query")) {
      return void res.end(JSON.stringify({ features: [
        { attributes: { label: "Test Hospital", type: "Land Allotments" }, geometry: { rings: [ALLOTMENT] } },
        { attributes: { label: null, type: null }, geometry: { rings: [ALLOTMENT] } },
        { attributes: { label: "Test Hospital", type: "Land Allotments" }, geometry: { rings: [ALLOTMENT] } },
      ] }));
    }
    if (u.pathname.endsWith("/3/query") || u.pathname.endsWith("/4/query")) return void res.end(JSON.stringify({ features: [] }));
    plotQuery = q; // the plot layer (7)
    const where = q.get("where") ?? "";
    if (where.includes("55-555-5555-55-E55")) return void res.end(JSON.stringify({ error: { code: 500, message: "boom" } }));
    if (where === "UPPER(plot_code) LIKE '%2974-11-C18%'") return void res.end(JSON.stringify({ features: [
      { attributes: { plot_code: "13-535-2974-11-C18", village: "Thullur" } }, { attributes: { plot_code: "13-540-2974-11-C18", village: "Mandadam" } }] }));
    if (where.includes("13-535-2974-11-C18")) {
      // Mirror a careless server: it would return the personal fields if they were requested.
      const wanted = (q.get("outFields") ?? "").split(",");
      const attributes = Object.fromEntries(Object.entries(REAL_LIKE.attributes).filter(([k]) => wanted.includes(k)));
      return void res.end(JSON.stringify({ features: [{ attributes, geometry: REAL_LIKE.geometry }] }));
    }
    res.end(JSON.stringify({ features: [] }));
  }).listen(0);
  cfg.apcrdaBase = `http://localhost:${(upstream.address() as AddressInfo).port}/MapServer/7`;
  db = await openDb(undefined, undefined);
  await migrate(db);
  app = track(createApp(db, cfg).listen(0));
  base = `http://localhost:${(app.address() as AddressInfo).port}/api`;
});
after(async () => {
  for (const srv of [...openServers, upstream]) { srv.closeAllConnections?.(); srv.close(); }
  await db.close();
});

const get = async (path: string) => { const r = await fetch(base + path); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null }; };

test("looks up a plot by code, never requests personal fields, and caches", async () => {
  const st = (await get("/apcrda/status")).body;
  assert.equal(st.enabled, true);
  assert.equal(st.layerId, 7);
  assert.match(st.mapService, /\/MapServer$/);
  assert.equal((await get("/apcrda/bad%27%3Bdrop")).status, 400);
  assert.equal((await get("/apcrda/ab")).status, 400);
  assert.equal(upstreamHits, 0);

  const r = await get("/apcrda/13-535-2974-11-c18"); // lower case input is normalised
  assert.equal(r.status, 200);
  assert.equal(plotQuery.get("where"), "plot_code='13-535-2974-11-C18'");
  const asked = (plotQuery.get("outFields") ?? "").split(",");
  assert.ok(!asked.includes("farmer_n") && !asked.includes("regcode"), "personal fields must not be requested");
  assert.equal(plotQuery.get("outSR"), "4326");

  const p = r.body.plot;
  assert.equal(p.plotCode, "13-535-2974-11-C18");
  assert.equal(p.codeOld, "OLD-11");
  assert.equal(p.village, "Thullur");
  assert.equal(p.allottedSqYd, 1000);
  assert.equal(p.lengthFt, 105);
  assert.deepEqual(p.neighbours, { north: "13-119-535-2974-10-C18", east: "15.6 mtr Road", south: "13-119-535-2974-12-C18", west: "13-119-535-2974-3-C18" });
  assert.deepEqual(p.boundary[0], [16.5033, 80.4545]); // [lat, lng]
  assert.ok(Math.abs(p.center.lat - 16.50345) < 1e-4 && Math.abs(p.center.lng - 80.4546) < 1e-4);
  assert.match(p.mapsLink, /^https:\/\/www\.google\.com\/maps\?q=16\.50/);
  assert.ok(!JSON.stringify(r.body).includes("MUST NOT LEAK") && !JSON.stringify(r.body).includes("SECRET-REG"));
  assert.equal(r.body.cached, false);

  // Facing is worked out from the side that borders a road.
  assert.deepEqual(p.roadSides, [{ direction: "East", label: "15.6 mtr Road", widthM: 15.6 }]);
  assert.equal(p.suggestedFacing, "East");

  // Nearby allotments: unnamed ones dropped, duplicates merged, distance measured to the polygon edge.
  assert.equal(p.allocations.length, 1);
  assert.equal(p.allocations[0].name, "Test Hospital");
  assert.ok(p.allocations[0].distanceM > 100 && p.allocations[0].distanceM < 180, `distance was ${p.allocations[0].distanceM}`);
  assert.deepEqual(p.hazards, []);

  assert.deepEqual(p.snapshots.map((s: any) => s.zoom), ["near", "medium", "far"]);
  assert.equal(p.snapshots[1].path, "/api/apcrda/13-535-2974-11-C18/snapshot?zoom=medium");
  assert.ok(p.snapshots[0].groundWidthM < p.snapshots[1].groundWidthM && p.snapshots[1].groundWidthM < p.snapshots[2].groundWidthM);
  assert.ok(p.snapshots[1].groundWidthM > 1300 && p.snapshots[1].groundWidthM < 1600, `medium width ${p.snapshots[1].groundWidthM}`);
  assert.ok(p.snapshots[2].groundWidthM > 5500 && p.snapshots[2].groundWidthM < 6200, `far width ${p.snapshots[2].groundWidthM}`);
  assert.equal(p.snapshots[0].polygonPx.length, 5);

  const before = upstreamHits;
  const again = await get("/apcrda/13-535-2974-11-C18");
  assert.equal(again.body.cached, true);
  assert.equal(upstreamHits, before, "second lookup is served from the cache");
});

test("serves a cached plan-view snapshot", async () => {
  const hits0 = exportHits;
  const r1 = await fetch(`${base}/apcrda/13-535-2974-11-C18/snapshot`);
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await r1.arrayBuffer()), PNG);
  assert.equal(exportHits, hits0 + 1);
  const r2 = await fetch(`${base}/apcrda/13-535-2974-11-C18/snapshot`);
  assert.equal(r2.status, 200);
  await r2.arrayBuffer();
  assert.equal(exportHits, hits0 + 1, "second request comes from the cache");
  // Wider views are separate pictures with their own cache entries.
  const medium = await fetch(`${base}/apcrda/13-535-2974-11-C18/snapshot?zoom=medium`);
  assert.equal(medium.status, 200); await medium.arrayBuffer();
  assert.equal(exportHits, hits0 + 2);
  assert.equal((await fetch(`${base}/apcrda/13-535-2974-11-C18/snapshot?zoom=far`)).status, 200);
  assert.equal(exportHits, hits0 + 3);
  await (await fetch(`${base}/apcrda/13-535-2974-11-C18/snapshot?zoom=medium`)).arrayBuffer();
  assert.equal(exportHits, hits0 + 3, "medium view is cached too");
  assert.equal((await fetch(`${base}/apcrda/13-535-2974-11-C18/snapshot?zoom=huge`)).status, 400);
  assert.equal((await fetch(`${base}/apcrda/99-999-9999-99-X99/snapshot`)).status, 404);
});

test("thumbnails use a light lookup and remember codes APCRDA doesn't know", async () => {
  // A fresh database has no cached record, like a first visit.
  const db2 = await openDb(undefined, undefined);
  await migrate(db2);
  const app2 = track(createApp(db2, cfg).listen(0));
  const b2 = `http://localhost:${(app2.address() as AddressInfo).port}/api`;

  const ctx0 = contextHits, exp0 = exportHits;
  const ok = await fetch(`${b2}/apcrda/13-535-2974-11-C18/snapshot?zoom=medium`);
  assert.equal(ok.status, 200);
  assert.equal(exportHits, exp0 + 1);
  assert.equal(contextHits, ctx0, "no nearby-allotment queries just to draw a thumbnail");

  const hits0 = upstreamHits;
  assert.equal((await fetch(`${b2}/apcrda/99-999-9999-99-X99/snapshot?zoom=medium`)).status, 404);
  const afterFirst = upstreamHits;
  assert.ok(afterFirst > hits0);
  assert.equal((await fetch(`${b2}/apcrda/99-999-9999-99-X99/snapshot?zoom=medium`)).status, 404);
  assert.equal(upstreamHits, afterFirst, "the second miss is answered from the remembered result");
  app2.close(); await db2.close();
});

test("snapshot frame and distance maths", () => {
  const f = snapshotFrame([[16.5033, 80.4545], [16.5033, 80.4547], [16.5036, 80.4547], [16.5036, 80.4545], [16.5033, 80.4545]])!;
  assert.equal(f.width, 800); assert.equal(f.height, 600);
  const w = f.bbox[2] - f.bbox[0], h = f.bbox[3] - f.bbox[1];
  assert.ok(Math.abs(w / h - 4 / 3) < 1e-9, "frame keeps the 4:3 picture shape");
  for (const [x, y] of f.polygonPx) assert.ok(x > 0 && x < 800 && y > 0 && y < 600, "plot outline lies inside the picture");
  const far = snapshotFrame([[16.5033, 80.4545], [16.5033, 80.4547], [16.5036, 80.4547], [16.5036, 80.4545], [16.5033, 80.4545]], "far")!;
  assert.ok(far.groundWidthM > 5500 && far.groundWidthM < 6200);
  // Inside a polygon is 0; a point ~111 m north of a square's top edge is ~111 m away.
  const sq = [[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001], [0, 0]]];
  assert.equal(distanceToPolygonM(0.0005, 0.0005, sq), 0);
  assert.ok(Math.abs(distanceToPolygonM(0.002, 0.0005, sq) - 110.6) < 2);
});

test("search by the last parts of a code lists the matching full codes", async () => {
  const r = await get("/apcrda/search?q=2974-11-c18");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.matches.map((m: any) => m.code), ["13-535-2974-11-C18", "13-540-2974-11-C18"]);
  assert.equal(r.body.matches[1].village, "Mandadam");
  assert.equal((await get("/apcrda/search?q=2974")).status, 400, "one part is too vague");
  assert.equal((await get("/apcrda/search?q=1'%20OR%201=1--")).status, 400, "only letters, digits and dashes");
  assert.deepEqual((await get("/apcrda/search?q=13-535-2974-11-C18")).body.matches, [{ code: "13-535-2974-11-C18", village: null }]);
});

test("maps upstream failures to clear errors", async () => {
  assert.equal((await get("/apcrda/99-999-9999-99-X99")).status, 404);
  assert.equal((await get("/apcrda/55-555-5555-55-E55")).status, 502);
  const down = track(createApp(db, { ...cfg, apcrdaBase: "http://localhost:1/MapServer/7" }).listen(0));
  const r = await fetch(`http://localhost:${(down.address() as AddressInfo).port}/api/apcrda/13-535-2974-11-C18-X`);
  assert.equal(r.status, 504);
  down.close();
});

test("is off unless enabled", async () => {
  const off = track(createApp(db, { ...cfg, apcrdaLookup: false }).listen(0));
  const port = (off.address() as AddressInfo).port;
  assert.equal((await (await fetch(`http://localhost:${port}/api/apcrda/status`)).json()).enabled, false);
  assert.equal((await fetch(`http://localhost:${port}/api/apcrda/13-535-2974-11-C18`)).status, 503);
  assert.equal((await fetch(`http://localhost:${port}/api/apcrda/13-535-2974-11-C18/snapshot`)).status, 503);
  off.close();
});

// ---- Retention: prefetch on approval, keep older copies, prune, refresh ----
async function freshApp(c: Config = cfg) {
  const d = await openDb(undefined, undefined);
  await migrate(d);
  await seed(d, c);
  const srv = track(createApp(d, c).listen(0));
  const url = `http://localhost:${(srv.address() as AddressInfo).port}/api`;
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const r = await fetch(url + path, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const t = await r.text();
    return { status: r.status, body: t ? JSON.parse(t) : null };
  };
  return { d, srv, url, call, close: async () => { srv.close(); await d.close(); } };
}
const plotBody = { title: "Warm plot", village: "Thullur", type: "Commercial", facing: "East", sizeSqYd: 1000, pricePerSqYd: 40000, plotCode: "13-535-2974-11-C18" };
const rows = async (d: Db, sql: string) => (await d.query<{ n: number }>(sql)).rows[0].n;

test("approving a listing fetches its APCRDA details and pictures ahead of time", async () => {
  const x = await freshApp();
  const admin = (await x.call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token;

  // Admin-posted listings are approved at once, so the details and all three pictures are fetched then.
  const exp0 = exportHits;
  assert.equal((await x.call("POST", "/plots", plotBody, admin)).status, 201);
  assert.equal(exportHits, exp0 + 3);
  assert.equal(await rows(x.d, "SELECT count(*)::int AS n FROM apcrda_snapshots WHERE code LIKE '13-535-2974-11-C18%'"), 3);
  assert.equal(await rows(x.d, "SELECT count(*)::int AS n FROM apcrda_cache"), 1);

  const hits = upstreamHits;
  for (const z of ["near", "medium", "far"]) assert.equal((await fetch(`${x.url}/apcrda/13-535-2974-11-C18/snapshot?zoom=${z}`)).status, 200);
  assert.equal((await x.call("GET", "/apcrda/13-535-2974-11-C18")).status, 200);
  assert.equal(upstreamHits, hits, "visitors are served from storage, APCRDA is not called");

  // A user's listing stays pending (nothing fetched) until an admin approves it.
  await x.d.query("DELETE FROM apcrda_snapshots"); await x.d.query("DELETE FROM apcrda_cache");
  await x.d.query("DELETE FROM plots"); // the same plot code cannot be listed twice
  const user = (await x.call("POST", "/auth/register", { name: "Uma", email: "uma@test.local", password: "password123", phone: "9876543210" })).body.token;
  await x.d.query("UPDATE users SET phone_verified = true WHERE email = $1", ["uma@test.local"]);
  const minePost = await x.call("POST", "/plots", { ...plotBody, title: "Pending plot" }, user);
  assert.equal(minePost.status, 201, JSON.stringify(minePost.body));
  const mine = minePost.body;
  assert.equal(exportHits, exp0 + 3);
  const approved = await x.call("PATCH", `/admin/plots/${mine.id}/status`, { status: "approved" }, admin);
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(exportHits, exp0 + 6, "approval fetches the pictures");

  // Admin refresh: only admins, needs a code, and fetches everything again.
  assert.equal((await x.call("POST", `/admin/plots/${mine.id}/apcrda-refresh`, undefined, user)).status, 403);
  assert.equal((await x.call("POST", `/admin/plots/${mine.id}/apcrda-refresh`, undefined, admin)).status, 204);
  assert.equal(exportHits, exp0 + 9);

  // Private plot number: the picture is served by listing number and is always the wide view, whatever zoom is asked for.
  const byId = async (zoom: string) => { const r = await fetch(`${x.url}/apcrda/plot/${mine.id}/snapshot?zoom=${zoom}`); return { status: r.status, type: r.headers.get("content-type") }; };
  assert.deepEqual(await byId("far"), { status: 200, type: "image/png" });
  await x.d.query("UPDATE plots SET hide_plot_code = true WHERE id = $1", [mine.id]);
  const before = exportHits;
  assert.equal((await byId("near")).status, 200);
  assert.equal((await byId("medium")).status, 200);
  assert.equal(exportHits, before, "near and medium were not even fetched: the stored wide view was served");
  assert.equal((await fetch(`${x.url}/apcrda/plot/99999/snapshot`)).status, 404);
  const noCode = (await x.call("POST", "/plots", { ...plotBody, plotCode: "", title: "No code" }, admin)).body;
  assert.equal((await x.call("POST", `/admin/plots/${noCode.id}/apcrda-refresh`, undefined, admin)).status, 400);

  const stats = (await x.call("GET", "/admin/stats", undefined, admin)).body;
  assert.equal(stats.apcrdaPictures, 3);
  assert.ok(stats.apcrdaMegabytes >= 0);
  await x.close();
});

test("keeps serving older copies when APCRDA is down, and prunes very old ones", async () => {
  const x = await freshApp();
  const code = "13-535-2974-11-C18";
  assert.equal((await fetch(`${x.url}/apcrda/${code}`)).status, 200);
  const good = Buffer.from(await (await fetch(`${x.url}/apcrda/${code}/snapshot`)).arrayBuffer());

  // Both copies are past their fresh period, and APCRDA is unreachable.
  await x.d.query("UPDATE apcrda_cache SET fetched_at = now() - interval '20 days'");
  await x.d.query("UPDATE apcrda_snapshots SET fetched_at = now() - interval '60 days'");
  const downCfg = { ...cfg, apcrdaBase: "http://localhost:1/MapServer/7" };
  const down = track(createApp(x.d, downCfg).listen(0));
  const dUrl = `http://localhost:${(down.address() as AddressInfo).port}/api`;
  const plot = await (await fetch(`${dUrl}/apcrda/${code}`)).json();
  assert.equal(plot.stale, true);
  assert.equal(plot.plot.plotCode, code);
  const old = await fetch(`${dUrl}/apcrda/${code}/snapshot`);
  assert.equal(old.status, 200);
  assert.deepEqual(Buffer.from(await old.arrayBuffer()), good);
  // With no stored copy there is nothing to fall back on.
  assert.equal((await fetch(`${dUrl}/apcrda/13-535-2974-12-C18`)).status, 504);

  // Very old copies are deleted.
  await x.d.query("UPDATE apcrda_cache SET fetched_at = now() - interval '100 days'");
  await x.d.query("UPDATE apcrda_snapshots SET fetched_at = now() - interval '200 days'");
  await warmApcrda(x.d, downCfg, "13-999-9999-99-Z99");
  assert.equal(await rows(x.d, "SELECT count(*)::int AS n FROM apcrda_cache"), 0);
  assert.equal(await rows(x.d, "SELECT count(*)::int AS n FROM apcrda_snapshots"), 0);
  down.close();
  await x.close();
});
