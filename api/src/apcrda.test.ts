import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, type Db } from "./db.js";
import { migrate } from "./migrations.js";
import { createApp } from "./app.js";
import { distanceToPolygonM, forgetCopy, pruneApcrda, snapshotFrame, tileBbox } from "./apcrda.js";
import { blankTile, RENDER_VERSION } from "./lpsRender.js";
import { insertCopy, pngSize } from "./lpsTestCopy.js";
import { toMerc } from "./lpsStore.js";
import { seed } from "./seed.js";
import type { Config } from "./config.js";

// Everything here is served from a copy written straight into the lps_* tables. Nothing talks to APCRDA.
const cfg: Config = {
  port: 0, pgliteDir: "", jwtSecret: "t", corsOrigin: "http://localhost", rateLimit: false, seedSamples: false,
  apcrdaLookup: true, production: false, requirePhoneVerified: false, appUrl: "http://site.test", adminEmail: "admin@test.local", adminPassword: "admin-pass-123", leadsEmail: "",
};
const CODE = "13-535-2974-11-C18";

// Servers and databases started by tests. They are all closed in after(), so a failing test can never keep the process alive.
const servers: Server[] = [];
const dbs: Db[] = [];
let db: Db, base: string, version: number;

async function startApp(c: Config = cfg, d?: Db) {
  if (!d) { d = await openDb(undefined, undefined); dbs.push(d); await migrate(d); await seed(d, c); }
  const srv = createApp(d, c).listen(0);
  servers.push(srv);
  const url = `http://localhost:${(srv.address() as AddressInfo).port}/api`;
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const r = await fetch(url + path, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const t = await r.text();
    return { status: r.status, body: t ? JSON.parse(t) : null, headers: r.headers };
  };
  const png = async (path: string) => {
    const r = await fetch(url + path);
    return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
  };
  return { d, url, call, png };
}
const count = async (d: Db, sql: string, params: unknown[] = []) => (await d.query<{ n: number }>(sql, params)).rows[0].n;

let main: Awaited<ReturnType<typeof startApp>>;
before(async () => {
  main = await startApp();
  db = main.d; base = main.url;
});
after(async () => {
  for (const s of servers) { s.closeAllConnections?.(); s.close(); }
  for (const d of dbs) await d.close();
});

test("R6.2 with no copy the features are off and say so", async () => {
  const st = (await main.call("GET", "/apcrda/status")).body;
  assert.deepEqual(st, { enabled: false, copiedAt: null, plots: 0, version: null, tiles: null, legend: [] });
  assert.equal((await main.call("GET", `/apcrda/${CODE}`)).status, 503);
  assert.equal((await main.call("GET", "/apcrda/search?q=2974-11-C18")).status, 503);
  assert.equal((await main.png(`/apcrda/${CODE}/snapshot`)).status, 503);
  assert.equal((await main.png("/apcrda/tiles/16/46423/30201.png")).status, 503);
  version = await insertCopy(db);
});

test("R6.1 R6.3 R5.7 status gives the copy date, count, tiles and the zones present, with no APCRDA URLs", async () => {
  const r = await main.call("GET", "/apcrda/status");
  const st = r.body;
  assert.equal(st.enabled, true);
  assert.equal(st.plots, 3);
  assert.ok(!Number.isNaN(Date.parse(st.copiedAt)));
  assert.equal(st.version, `${version}.${RENDER_VERSION}`, "for picture URLs");
  const { bounds, ...tiles } = st.tiles;
  assert.deepEqual(tiles, { url: `/api/apcrda/tiles/{z}/{x}/{y}.png?v=${version}.${RENDER_VERSION}`, minZoom: 11, maxZoom: 19 });
  const [[s, w], [n, e]] = bounds;
  assert.ok(s <= 16.5030 && 16.5070 <= n && w <= 80.4545 && 80.4600 <= e, `bounds around the copy's plots and features: ${JSON.stringify(bounds)}`);
  // C2 and U2 are used (U2 spelt differently in the data); R3 is in APCRDA's legend but not in this copy.
  assert.deepEqual(st.legend, [
    { label: "C2- General commercial zone", fill: "rgb(78,198,241)", outline: "rgb(0,0,0)", hatch: null },
    { label: "U2- Road reserve zone", fill: "rgb(255,255,255)", outline: "rgb(0,0,0)", hatch: null },
  ]);
  assert.ok(!/apcrda\.org|MapServer|rest\/services/i.test(JSON.stringify(st)));

  // D12: a zone drawn as nothing is left out of the legend.
  const legend = (await db.query("SELECT legend FROM lps_sync WHERE id = $1", [version])).rows[0].legend;
  const hidden = legend.map((e: any) => e.value === "U2- Road reserve zone" ? { ...e, fill: [240, 240, 240, 0], outline: null, outlineWidth: null } : e);
  await db.query("UPDATE lps_sync SET legend = $1::jsonb WHERE id = $2", [JSON.stringify(hidden), version]);
  forgetCopy(db);
  try {
    assert.deepEqual((await main.call("GET", "/apcrda/status")).body.legend.map((e: any) => e.label), ["C2- General commercial zone"]);
  } finally {
    await db.query("UPDATE lps_sync SET legend = $1::jsonb WHERE id = $2", [JSON.stringify(legend), version]);
    forgetCopy(db);
  }
});

test("R3.1 R3.3 R3.5 looks up a plot from the copy", async () => {
  assert.equal((await main.call("GET", "/apcrda/bad%27%3Bdrop")).status, 400);
  assert.equal((await main.call("GET", "/apcrda/ab")).status, 400);
  const r = await main.call("GET", "/apcrda/13-535-2974-11-c18"); // lower case input is normalised
  assert.equal(r.status, 200);
  const st = (await main.call("GET", "/apcrda/status")).body;
  assert.equal(r.body.fetchedAt, st.copiedAt, "the copy date");
  assert.equal(r.body.cached, true);
  assert.equal(r.body.stale, false);

  const p = r.body.plot;
  assert.equal(p.plotCode, CODE);
  assert.equal(p.codeOld, "11-535-2974-C18");
  assert.equal(p.plotNo, 11);
  assert.equal(p.village, "Thullur");
  assert.equal(p.allottedSqYd, 1000);
  assert.equal(p.lengthFt, 105);
  assert.equal(p.widthFt, 85.7);
  assert.deepEqual([p.township, p.sector, p.colony, p.block], [13, 119, 535, 2974]);
  assert.deepEqual(p.neighbours, { north: "13-119-535-2974-10-C18", east: "15.6 mtr Road", south: "13-119-535-2974-12-C18", west: "13-119-535-2974-3-C18" });
  assert.deepEqual(p.boundary[0], [16.5033, 80.4545]); // [lat, lng]
  assert.ok(Math.abs(p.center.lat - 16.50345) < 1e-4 && Math.abs(p.center.lng - 80.4546) < 1e-4);
  assert.match(p.mapsLink, /^https:\/\/www\.google\.com\/maps\?q=16\.50/);
  assert.equal(p.source, "APCRDA GIS");

  // Facing is worked out from the side that borders a road.
  assert.deepEqual(p.roadSides, [{ direction: "East", label: "15.6 mtr Road", widthM: 15.6 }]);
  assert.equal(p.suggestedFacing, "East");

  // Nearby allotments: unnamed ones dropped, duplicates merged, distance measured to the polygon edge.
  assert.equal(p.allocations.length, 1);
  assert.equal(p.allocations[0].name, "Test Hospital");
  assert.equal(p.allocations[0].kind, "Land Allotments");
  assert.ok(p.allocations[0].distanceM > 100 && p.allocations[0].distanceM < 180, `distance was ${p.allocations[0].distanceM}`);
  // The burial ground ~370 m away is listed; the tank ~2.9 km away is not.
  assert.equal(p.hazards.length, 1);
  assert.equal(p.hazards[0].kind, "Burial ground");
  assert.ok(p.hazards[0].distanceM > 330 && p.hazards[0].distanceM < 420, `distance was ${p.hazards[0].distanceM}`);

  assert.deepEqual(p.snapshots.map((s: any) => s.zoom), ["near", "medium", "far"]);
  assert.equal(p.snapshots[1].path, `/api/apcrda/${CODE}/snapshot?zoom=medium&v=${version}.${RENDER_VERSION}`, "the URL changes with the copy and the drawing");
  assert.ok(p.snapshots[1].groundWidthM > 1300 && p.snapshots[1].groundWidthM < 1600, `medium width ${p.snapshots[1].groundWidthM}`);
  assert.ok(p.snapshots[2].groundWidthM > 5500 && p.snapshots[2].groundWidthM < 6200, `far width ${p.snapshots[2].groundWidthM}`);
  assert.equal(p.snapshots[0].polygonPx.length, 5);
});

test("R3.4 an unknown code is a 404 with a clear message", async () => {
  const r = await main.call("GET", "/apcrda/99-999-9999-99-X99");
  assert.equal(r.status, 404);
  assert.equal(r.body.error, "No plot found with that code in APCRDA records");
});

test("R3.2 search by the last parts of a code lists the matching full codes", async () => {
  const r = await main.call("GET", "/apcrda/search?q=2974-11-c18");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.matches, [{ code: "13-535-2974-11-C18", village: "Thullur" }, { code: "13-540-2974-11-C18", village: "Mandadam" }]);
  assert.equal((await main.call("GET", "/apcrda/search?q=2974")).status, 400, "one part is too vague");
  assert.equal((await main.call("GET", "/apcrda/search?q=1'%20OR%201=1--")).status, 400, "only letters, digits and dashes");
  assert.deepEqual((await main.call("GET", `/apcrda/search?q=${CODE}`)).body.matches, [{ code: CODE, village: null }]);
});

test("R4.1 R4.5 R4.6 R9.2 draws a picture once, stores it, and keeps it off shared caches", async () => {
  const r1 = await main.png(`/apcrda/${CODE}/snapshot`);
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get("content-type"), "image/png");
  assert.equal(r1.headers.get("cache-control"), "private, max-age=86400");
  assert.deepEqual(pngSize(r1.buf), { width: 800, height: 600 });
  assert.equal(await count(db, "SELECT count(*)::int AS n FROM lps_pictures WHERE key = $1 AND sync_id = $2", [`${CODE}|near|r${RENDER_VERSION}`, version]), 1);
  await db.query("UPDATE lps_pictures SET drawn_at = now() - interval '1 day'");
  const r2 = await main.png(`/apcrda/${CODE}/snapshot`);
  assert.deepEqual(r2.buf, r1.buf);
  assert.equal(await count(db, "SELECT count(*)::int AS n FROM lps_pictures WHERE drawn_at > now() - interval '1 hour'"), 0, "served from storage, not drawn again");

  for (const zoom of ["medium", "far"]) {
    const r = await main.png(`/apcrda/${CODE}/snapshot?zoom=${zoom}`);
    assert.equal(r.status, 200);
    assert.deepEqual(pngSize(r.buf), { width: 800, height: 600 });
  }
  assert.equal(await count(db, "SELECT count(*)::int AS n FROM lps_pictures"), 3);
  assert.equal((await main.png(`/apcrda/${CODE}/snapshot?zoom=huge`)).status, 400);
  assert.equal((await main.png("/apcrda/99-999-9999-99-X99/snapshot")).status, 404);
});

test("R4.5 pictures from an older copy are not served, and pruning removes them and very old ones", async () => {
  const d = await openDb(undefined, undefined); dbs.push(d); await migrate(d);
  const v1 = await insertCopy(d);
  const x = await startApp(cfg, d);
  assert.equal((await x.png(`/apcrda/${CODE}/snapshot`)).status, 200);
  await d.query("UPDATE lps_pictures SET png = '\\x00'"); // marks the stored picture
  const v2 = await insertCopy(d); // a new copy
  await d.query("INSERT INTO lps_pictures (key, png, sync_id) VALUES ($1, '\\x00', $2)", [`${CODE}|near|r${RENDER_VERSION}`, v1]); // left over from the old one
  const r = await x.png(`/apcrda/${CODE}/snapshot`);
  assert.deepEqual(pngSize(r.buf), { width: 800, height: 600 }, "drawn again for the new copy");
  assert.equal(await count(d, "SELECT count(*)::int AS n FROM lps_pictures WHERE sync_id = $1", [v2]), 1);

  const sfx = `|near|r${RENDER_VERSION}`;
  await d.query("INSERT INTO lps_pictures (key, png, sync_id) VALUES ($1, '\\x00', $3), ($2, '\\x00', $4), ('Z|near|r1', '\\x00', $4)", [`X${sfx}`, `Y${sfx}`, v1, v2]);
  await d.query("UPDATE lps_pictures SET drawn_at = now() - interval '200 days' WHERE key = $1", [`Y${sfx}`]);
  await pruneApcrda(d); // X: older copy; Y: very old; Z: drawn by an earlier version of the renderer
  assert.deepEqual((await d.query("SELECT key FROM lps_pictures ORDER BY key")).rows.map((x) => x.key), [`${CODE}${sfx}`]);
});

test("R5.1 R5.4 R5.5 R9.2 map tiles", async () => {
  const c = toMerc(16.50345, 80.4546);
  const z = 17, n = 2 ** z, size = 40075016.68557849 / n;
  const x = Math.floor((c.x + 20037508.342789244) / size), y = Math.floor((20037508.342789244 - c.y) / size);
  const bb = tileBbox(z, x, y);
  assert.ok(bb[0] <= c.x && c.x <= bb[2] && bb[1] <= c.y && c.y <= bb[3], "the tile maths puts the plot inside its tile");

  const t = await main.png(`/apcrda/tiles/${z}/${x}/${y}.png?v=${version}.${RENDER_VERSION}`);
  assert.equal(t.status, 200);
  assert.equal(t.headers.get("content-type"), "image/png");
  assert.equal(t.headers.get("cache-control"), "private, max-age=604800, immutable");
  assert.deepEqual(pngSize(t.buf), { width: 256, height: 256 });
  assert.notDeepEqual(t.buf, blankTile(), "the plot is drawn");
  assert.ok(t.buf.length < 50_000, `tile is ${t.buf.length} bytes`);

  // Far from the copy: the shared transparent tile.
  const away = await main.png("/apcrda/tiles/17/0/0.png");
  assert.equal(away.status, 200);
  assert.deepEqual(away.buf, blankTile());

  for (const bad of ["10/0/0", "20/0/0", `17/${n}/0`, "17/0/-1", "17/a/0", "17/0/0.5"]) {
    assert.equal((await main.png(`/apcrda/tiles/${bad}.png`)).status, 404, bad);
  }
  assert.equal((await main.png(`/apcrda/tiles/${z}/${x}/${y}.jpg`)).status, 404);
});

test("R5.1 zoomed-out tiles show the region's plots, are drawn once and then kept in memory", async () => {
  const d = await openDb(undefined, undefined); dbs.push(d); await migrate(d);
  await insertCopy(d);
  const x = await startApp(cfg, d);
  const c = toMerc(16.50345, 80.4546), size = 40075016.68557849 / 2 ** 11;
  const tile = `/apcrda/tiles/11/${Math.floor((c.x + 20037508.342789244) / size)}/${Math.floor((20037508.342789244 - c.y) / size)}.png`;
  const first = await x.png(tile);
  assert.equal(first.status, 200);
  assert.notDeepEqual(first.buf, blankTile(), "the plots show at zoom 11");
  await d.query("UPDATE lps_plots SET zone = 'R3-Medium to high density zone'"); // a redraw would look different...
  assert.deepEqual((await x.png(tile)).buf, first.buf, "...but the kept tile is served");
});

test("R5.6 tiles count against their own limit, not the general one; lookups have a per-visitor limit", async () => {
  const x = await startApp({ ...cfg, rateLimit: true }, db);
  const tile = await x.png("/apcrda/tiles/17/0/0.png");
  assert.equal(tile.status, 200);
  assert.equal(tile.headers.get("ratelimit-limit"), "3000");
  const lookup = await x.call("GET", `/apcrda/${CODE}`);
  assert.equal(lookup.status, 200);
  assert.equal(lookup.headers.get("ratelimit-limit"), "300", "the lookup limit is the last one applied");
  for (let i = 0; i < 299; i++) await x.call("GET", "/apcrda/99-999-9999-99-X99");
  const over = await x.call("GET", `/apcrda/${CODE}`);
  assert.equal(over.status, 429);
  assert.equal((await x.call("GET", "/apcrda/search?q=2974-11-C18")).status, 429, "search shares the budget");
});

test("R6.1 APCRDA_LOOKUP=false turns everything off even with a copy", async () => {
  const x = await startApp({ ...cfg, apcrdaLookup: false }, db);
  assert.equal((await x.call("GET", "/apcrda/status")).body.enabled, false);
  assert.equal((await x.call("GET", `/apcrda/${CODE}`)).status, 503);
  assert.equal((await x.png(`/apcrda/${CODE}/snapshot`)).status, 503);
  assert.equal((await x.png("/apcrda/tiles/17/0/0.png")).status, 503);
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

// ---- Pictures drawn ahead of time, Admin redraw, hidden codes, stats ----
const plotBody = { title: "Warm plot", village: "Thullur", type: "Commercial", facing: "East", sizeSqYd: 1000, pricePerSqYd: 40000, plotCode: CODE };

test("R4.4 R6.4 R6.5 approval draws the pictures ahead of time; Admin redraws them; hidden codes get the wide view only", async () => {
  const x = await startApp();
  await insertCopy(x.d);
  const pictures = () => count(x.d, "SELECT count(*)::int AS n FROM lps_pictures WHERE key LIKE $1", [`${CODE}|%`]);
  const admin = (await x.call("POST", "/auth/login", { email: cfg.adminEmail, password: cfg.adminPassword })).body.token;

  // Admin-posted listings are approved at once, so all three pictures are drawn then.
  assert.equal((await x.call("POST", "/plots", plotBody, admin)).status, 201);
  assert.equal(await pictures(), 3);

  // A user's listing stays pending (nothing drawn) until an admin approves it.
  await x.d.query("DELETE FROM lps_pictures");
  await x.d.query("DELETE FROM plots"); // the same plot code cannot be listed twice
  const user = (await x.call("POST", "/auth/register", { name: "Uma", email: "uma@test.local", password: "password123", phone: "9876543210" })).body.token;
  await x.d.query("UPDATE users SET phone_verified = true WHERE email = $1", ["uma@test.local"]);
  const minePost = await x.call("POST", "/plots", { ...plotBody, title: "Pending plot" }, user);
  assert.equal(minePost.status, 201, JSON.stringify(minePost.body));
  const mine = minePost.body;
  assert.equal(await pictures(), 0);
  const approved = await x.call("PATCH", `/admin/plots/${mine.id}/status`, { status: "approved" }, admin);
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(await pictures(), 3, "approval draws the pictures");

  // Admin redraw: only admins, needs a code, and draws everything again.
  await x.d.query("UPDATE lps_pictures SET drawn_at = now() - interval '1 day'");
  assert.equal((await x.call("POST", `/admin/plots/${mine.id}/apcrda-refresh`, undefined, user)).status, 403);
  assert.equal((await x.call("POST", `/admin/plots/${mine.id}/apcrda-refresh`, undefined, admin)).status, 204);
  assert.equal(await count(x.d, "SELECT count(*)::int AS n FROM lps_pictures WHERE drawn_at > now() - interval '1 hour'"), 3);

  // Private plot number: the picture is served by listing number and is always the wide view, whatever zoom is asked for.
  const far = await x.png(`/apcrda/plot/${mine.id}/snapshot?zoom=far`);
  assert.equal(far.status, 200);
  assert.equal(far.headers.get("cache-control"), "private, max-age=86400");
  await x.d.query("UPDATE plots SET hide_plot_code = true WHERE id = $1", [mine.id]);
  assert.deepEqual((await x.png(`/apcrda/plot/${mine.id}/snapshot?zoom=near`)).buf, far.buf);
  assert.deepEqual((await x.png(`/apcrda/plot/${mine.id}/snapshot?zoom=medium`)).buf, far.buf);
  assert.equal((await x.png("/apcrda/plot/99999/snapshot")).status, 404);
  const noCode = (await x.call("POST", "/plots", { ...plotBody, plotCode: "", title: "No code" }, admin)).body;
  assert.equal((await x.call("POST", `/admin/plots/${noCode.id}/apcrda-refresh`, undefined, admin)).status, 400);

  // R6.4 moved to the Admin page's System tab (spec 2026-12-22-admin-system-page, R2.10).
  const sys = (await x.call("GET", "/admin/apcrda", undefined, admin)).body;
  assert.equal(sys.pictures.count, 3);
  assert.ok(sys.pictures.megabytes >= 0);
  assert.equal(sys.copy.plots, 3);
  assert.ok(sys.copy.copiedAt);
  const [last] = (await x.call("GET", "/admin/apcrda/runs?limit=1", undefined, admin)).body;
  assert.equal(last.outcome, "updated");
  assert.equal(last.error, null);
  const stats = (await x.call("GET", "/admin/stats", undefined, admin)).body;
  assert.equal(stats.apcrdaCopy, undefined, "the Admin page's stats are its tab counts only");
});
