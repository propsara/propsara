import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, type Db } from "./db.js";
import { migrate } from "./migrations.js";
import { currentCopy } from "./lpsStore.js";
import { LAYERS, SyncError, syncLps, type SyncOptions } from "./lpsSync.js";

// A fake of APCRDA's ArcGIS services. Like the real one, it returns whatever fields are asked for,
// including the personal ones, so the tests can prove the sync never asks for them.
const PERSONAL = { farmer_n: "MUST NOT LEAK", aadhar_no: "123412341234", bb_mob_num: "9999999999", bb_address: "SECRET ADDRESS", regcode: "SECRET-REG" };
const PLOT_FIELDS = [...LAYERS.plots.fields, ...Object.keys(PERSONAL), "lu_desc"];

interface FakeLayer {
  meta: Record<string, unknown>;
  features: { attributes: Record<string, unknown>; geometry?: unknown }[];
  count?: number;
  failOnce?: Set<number>;
  failAlways?: Set<number>;
}
let layers: Record<string, FakeLayer>;
let requests: { path: string; params: URLSearchParams }[];

const square = (lng: number, lat: number, d = 0.0002) => ({ rings: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]] });
function plot(i: number, extra: Record<string, unknown> = {}) {
  return {
    attributes: {
      objectid: i, plot_code: `13-535-2974-${i}-C18`, plot_code_: `${i}-535-2974-C18`, plot_no: i, plot_categ: "C18",
      symbology: i % 2 ? "C2- General commercial zone" : "R3-Medium to high density zone", alloted_ex: 200, polylength: 60, polywidth: 30,
      lpsvillage: "Thullur", township: 13, sector: 119, colony: 535, block: i <= 5 ? 2974 : 2975,
      regcode_n: "17.0 mtr Road", regcode_e: " ", regcode_s: "13-119-535-2974-2-C18", regcode_w: null, lu_desc: "x", ...PERSONAL, ...extra,
    },
    geometry: square(80.45 + i * 0.0003, 16.50),
  };
}
const meta = (name: string, fields: string[], extra: Record<string, unknown> = {}) => ({
  name, geometryType: name === "ROADS_R1" ? "esriGeometryPolyline" : "esriGeometryPolygon", maxRecordCount: 1000, fields: fields.map((f) => ({ name: f })), advancedQueryCapabilities: { supportsPagination: true }, ...extra,
});
const LEGEND = {
  drawingInfo: {
    renderer: {
      type: "uniqueValue", field1: "symbology",
      uniqueValueInfos: [
        { value: "C2- General commercial zone", label: "C2- General commercial zone", symbol: { color: [78, 198, 241, 255], style: "esriSFSSolid", outline: { color: [0, 0, 0, 255], width: 0.4 } } },
        { value: "R3-Medium to high density zone", label: "R3-Medium to high density zone", symbol: { color: [255, 216, 104, 255], style: "esriSFSSolid", outline: { color: [0, 0, 0, 255], width: 0.4 } } },
        { value: "R1-Village planning zone", label: "R1-Village planning zone", symbol: { color: [0, 0, 0, 255], style: "esriSFSBackwardDiagonal", outline: { color: [0, 0, 0, 255], width: 0.01 } } },
      ],
    },
  },
};
function resetFake(plotCount = 7) {
  layers = {
    "ONLINEGISMAP/MapServer/6": { meta: meta("LPS Village", PLOT_FIELDS, { maxRecordCount: 3, ...structuredClone(LEGEND) }), features: Array.from({ length: plotCount }, (_, i) => plot(i + 1)) },
    "ONLINEGISMAP/MapServer/1": { meta: meta("ROADS_R1", ["objectid", "id", "department"]), features: [{ attributes: { objectid: 1, department: "R&B" }, geometry: { paths: [[[80.45, 16.499], [80.46, 16.499]]] } }] },
    "ONLINEGISMAP/MapServer/2": { meta: meta("BURIALGROUNDS_R1", ["objectid", "village", "descr", "survey_no"]), features: [{ attributes: { objectid: 1, village: "Thullur", descr: "Burial ground" }, geometry: square(80.452, 16.505, 0.001) }] },
    "ONLINEGISMAP/MapServer/3": { meta: meta("WATERBODY_R1", ["objectid", "village", "remarks"]), features: [{ attributes: { objectid: 1, village: "Thullur", remarks: "Tank" }, geometry: square(80.46, 16.51, 0.001) }] },
    "BBAS_GISMAP/MapServer/0": { meta: meta("Allocated Lands", ["objectid", "label", "type"]), features: [] },
  };
  requests = [];
}

let fake: Server, root: string;
const dbs: Db[] = [];
const fresh = async () => { const db = await openDb(undefined, undefined); dbs.push(db); await migrate(db); return db; };
const run = (db: Db, extra: SyncOptions = {}) => syncLps(db, { root, allowedHosts: ["localhost"], delayMs: 0, retryBaseMs: 1, ...extra });
const count = async (db: Db, table: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

before(async () => {
  fake = createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    const path = u.pathname.replace(/^\/svc\/APCRDAGIS\//, "");
    requests.push({ path, params: u.searchParams });
    res.setHeader("content-type", "application/json");
    const send = (body: unknown) => res.end(JSON.stringify(body));
    const svc = /^(\w+\/MapServer)$/.exec(path);
    if (svc) {
      return send({ layers: Object.keys(layers).filter((k) => k.startsWith(svc[1] + "/")).map((k) => ({ id: Number(k.split("/").pop()), name: (layers[k].meta as { name: string }).name })) });
    }
    const m = /^(\w+\/MapServer\/\d+)(\/query)?$/.exec(path);
    const layer = m && layers[m[1]];
    if (!layer) return send({ error: { code: 400, message: "Layer not found" } });
    if (!m[2]) return send(layer.meta);
    const q = u.searchParams;
    if (q.get("returnCountOnly") === "true") return send({ count: layer.count ?? layer.features.length });
    // Like APCRDA's server on 16 Dec 2026: a data query on an empty layer fails, though counting it works.
    if (!layer.features.length) return send({ error: { code: 400, message: "Failed to execute query.", details: [] } });
    const offset = Number(q.get("resultOffset") ?? 0), size = Number(q.get("resultRecordCount") ?? 1000);
    if (layer.failAlways?.has(offset)) { res.statusCode = 500; return res.end("{}"); }
    if (layer.failOnce?.delete(offset)) { res.statusCode = 500; return res.end("{}"); }
    const wanted = (q.get("outFields") ?? "").split(",");
    const slice = layer.features.slice(offset, offset + size).map((f) => ({
      attributes: Object.fromEntries(Object.entries(f.attributes).filter(([k]) => wanted.includes(k))), geometry: f.geometry,
    }));
    send({ features: slice, exceededTransferLimit: offset + size < layer.features.length });
  }).listen(0);
  root = `http://localhost:${(fake.address() as AddressInfo).port}/svc/APCRDAGIS`;
});
beforeEach(() => resetFake());
after(async () => {
  fake.closeAllConnections?.(); fake.close();
  for (const db of dbs) await db.close();
});

test("R1.2 R1.3 R2.1 R2.3 D10 copies the layers and the legend with its fill patterns, asking only for allow-listed fields", async () => {
  const db = await fresh();
  const report = await run(db);
  assert.equal(report.counts.plots, 7);
  assert.equal(report.counts.roads, 1);
  assert.equal(report.counts.burial, 1);
  assert.equal(report.counts.water, 1);

  // Every data request asked for exactly the allow-list of its layer.
  for (const [key, spec] of Object.entries(LAYERS)) {
    const asked = requests.filter((r) => r.path === `${spec.path}/query` && r.params.get("returnCountOnly") !== "true");
    const empty = !Object.values(layers).find((l) => (l.meta as { name: string }).name === spec.name)!.features.length;
    assert.equal(asked.length > 0, !empty, `${key} ${empty ? "is empty, so it was not queried for data" : "was downloaded"}`);
    for (const r of asked) assert.equal(r.params.get("outFields"), spec.fields.join(","), `${key} outFields`);
  }
  // Nothing personal was stored anywhere.
  const stored = JSON.stringify([
    (await db.query("SELECT to_jsonb(p) AS j FROM lps_plots p")).rows,
    (await db.query("SELECT to_jsonb(f) AS j FROM lps_features f")).rows,
    (await db.query("SELECT to_jsonb(s) AS j FROM lps_sync s")).rows,
  ]);
  for (const v of Object.values(PERSONAL)) assert.ok(!stored.includes(v), `${v} must not be stored`);

  const p = (await db.query("SELECT * FROM lps_plots WHERE code = '13-535-2974-1-C18'")).rows[0];
  assert.equal(p.village, "Thullur");
  assert.equal(p.code_old, "1-535-2974-C18");
  assert.equal(p.zone, "C2- General commercial zone");
  assert.equal(p.nbr_n, "17.0 mtr Road");
  assert.equal(p.nbr_e, null, "blank text is stored as null");
  assert.ok(Math.abs(p.rings[0][0][0] - 16.5) < 0.01, "outlines are stored as [lat, lng]");
  assert.ok(Math.abs(p.lat - 16.5001) < 0.0001 && Math.abs(p.lng - 80.4504) < 0.0001, "centre of the outline");

  const copy = await currentCopy(db);
  assert.equal(copy?.id, report.version);
  assert.deepEqual(copy?.legend.map((l) => l.value), ["C2- General commercial zone", "R3-Medium to high density zone", "R1-Village planning zone"]);
  assert.deepEqual(copy?.legend[0].fill, [78, 198, 241, 255]);
  assert.deepEqual(copy?.legend.map((l) => l.fillStyle), ["esriSFSSolid", "esriSFSSolid", "esriSFSBackwardDiagonal"], "fill patterns kept (D10)");
  assert.ok(copy!.counts.extent && copy!.counts.maxHalfSize > 0);
});

test("R1.5 pages through a layer and retries a failed request", async () => {
  const db = await fresh();
  layers["ONLINEGISMAP/MapServer/6"].failOnce = new Set([3]);
  await run(db);
  const offsets = requests.filter((r) => r.path === "ONLINEGISMAP/MapServer/6/query" && r.params.has("resultOffset")).map((r) => r.params.get("resultOffset"));
  assert.deepEqual(offsets, ["0", "3", "3", "6"], "pages of 3, the failed one asked again");
  assert.equal(await count(db, "lps_plots"), 7);
});

test("R1.9 a repeated plot code keeps the first record for lookups; the repeat is drawn only", async () => {
  const db = await fresh();
  layers["ONLINEGISMAP/MapServer/6"].features.push(plot(8, { plot_code: "13-535-2974-2-C18" }));
  const report = await run(db);
  assert.equal(report.counts.plots, 8);
  assert.equal(report.counts.codes, 7);
  assert.equal(report.counts.duplicates, 1);
  const rows = (await db.query("SELECT objectid, code FROM lps_plots WHERE objectid IN (2, 8) ORDER BY objectid")).rows;
  assert.deepEqual(rows, [{ objectid: 2, code: "13-535-2974-2-C18" }, { objectid: 8, code: null }]);
});

test("R1.9 parcels without a code (road reserves, parks, vacant plots) are stored for drawing, and records without an outline are counted", async () => {
  const db = await fresh();
  layers["ONLINEGISMAP/MapServer/6"].features.push(plot(8, { plot_code: " ", symbology: "U2- Road reserve zone" }));
  layers["ONLINEGISMAP/MapServer/6"].features.push(plot(10, { plot_code: "Residential Vacant" })); // a description, not a code
  layers["ONLINEGISMAP/MapServer/6"].features.push({ ...plot(9), geometry: null as unknown as ReturnType<typeof square> });
  const report = await run(db);
  assert.equal(report.counts.plots, 9);
  assert.equal(report.counts.codes, 7);
  assert.equal(report.counts.uncoded, 2);
  assert.equal(report.counts.noOutline, 1);
  const road = (await db.query("SELECT code, zone, half, minx < maxx AS box FROM lps_plots WHERE objectid = 8")).rows[0];
  assert.deepEqual({ ...road, half: road.half > 0 }, { code: null, zone: "U2- Road reserve zone", half: true, box: true });
});

test("R1.4 R1.10 a renamed layer, missing field or different legend changes nothing and is recorded", async () => {
  const db = await fresh();
  await run(db);
  const before = await currentCopy(db);

  layers["ONLINEGISMAP/MapServer/6"].meta.name = "LPS_NEW";
  await assert.rejects(run(db), (e: Error) => e instanceof SyncError && /expected the layer "LPS Village"/.test(e.message) && /ONLINEGISMAP\/MapServer: .*6 LPS_NEW/.test(e.message));
  resetFake();
  layers["ONLINEGISMAP/MapServer/1"].meta = meta("ROADS_R1", ["objectid"]);
  await assert.rejects(run(db), /missing the field\(s\) department/);
  resetFake();
  (layers["ONLINEGISMAP/MapServer/6"].meta.drawingInfo as { renderer: { field1: string } }).renderer.field1 = "zoning";
  await assert.rejects(run(db), /legend is not keyed on "symbology"/);
  resetFake();
  layers["ONLINEGISMAP/MapServer/1"].meta.geometryType = "esriGeometryPolygon";
  await assert.rejects(run(db), /holds esriGeometryPolygon, expected esriGeometryPolyline/);

  assert.equal((await currentCopy(db))?.id, before?.id, "the copy in force is unchanged");
  assert.equal(await count(db, "lps_plots"), 7);
  const runs = (await db.query("SELECT ok, error, finished_at FROM lps_sync ORDER BY id")).rows;
  assert.equal(runs.length, 5);
  assert.ok(runs.slice(1).every((r) => !r.ok && r.error && r.finished_at), "failed runs are recorded with their error");
});

test("R1.7 a download short of APCRDA's count changes nothing", async () => {
  const db = await fresh();
  layers["ONLINEGISMAP/MapServer/6"].count = 20;
  await assert.rejects(run(db), /only 7 of the 20/);
  assert.equal(await count(db, "lps_plots"), 0);
  assert.equal(await currentCopy(db), null);
});

test("R1.7 a much smaller copy than the current one needs --force", async () => {
  const db = await fresh();
  resetFake(10);
  await run(db);
  resetFake(5);
  await assert.rejects(run(db), /much fewer than the 10/);
  assert.equal(await count(db, "lps_plots"), 10);
  const forced = await run(db, { force: true });
  assert.equal(forced.counts.plots, 5);
  assert.equal(await count(db, "lps_plots"), 5);
});

test("R1.6 a failure part-way leaves the old copy intact", async () => {
  const db = await fresh();
  await run(db);
  const before = (await db.query("SELECT code FROM lps_plots ORDER BY code")).rows;
  resetFake(9);
  layers["ONLINEGISMAP/MapServer/6"].failAlways = new Set([6]);
  await assert.rejects(run(db), /Could not read ONLINEGISMAP\/MapServer\/6\/query from APCRDA: HTTP 500\nNothing was changed/);
  assert.deepEqual((await db.query("SELECT code FROM lps_plots ORDER BY code")).rows, before);
});

test("R1.6 D11 a write that fails part-way is rolled back: the old copy and its pictures stay, and the run is recorded as failed", async () => {
  const db = await fresh();
  const first = await run(db);
  await db.query("INSERT INTO lps_pictures (key, png, sync_id) VALUES ('13-535-2974-1-C18|near', '\\x00', $1)", [first.version]);
  const before = (await db.query("SELECT objectid, code FROM lps_plots ORDER BY objectid")).rows;
  const features = await count(db, "lps_features");
  // Fail on the last statement of the write, after the old copy has been emptied and the new rows inserted.
  const failing: Db = {
    ...db,
    query: db.query, exec: db.exec, close: db.close,
    transaction: (fn) => db.transaction((tx) => fn({
      exec: tx.exec,
      query: (text, params) => /^UPDATE lps_sync SET counts/.test(text) ? Promise.reject(new Error("disk full")) : tx.query(text, params),
    })),
  };
  resetFake(8);
  await assert.rejects(run(failing), /disk full/);
  assert.deepEqual((await db.query("SELECT objectid, code FROM lps_plots ORDER BY objectid")).rows, before, "old plots");
  assert.equal(await count(db, "lps_features"), features, "old features");
  assert.equal(await count(db, "lps_pictures"), 1, "old pictures");
  assert.equal((await currentCopy(db))?.id, first.version, "the old copy is still the current one");
  const last = (await db.query("SELECT ok, error, finished_at FROM lps_sync ORDER BY id DESC LIMIT 1")).rows[0];
  assert.equal(last.ok, false);
  assert.match(last.error, /disk full/);
  assert.ok(last.finished_at);
});

test("R1.6 R4.5 a successful sync replaces the copy and clears stored pictures", async () => {
  const db = await fresh();
  const first = await run(db);
  await db.query("INSERT INTO lps_pictures (key, png, sync_id) VALUES ('13-535-2974-1-C18|near', '\\x00', $1)", [first.version]);
  resetFake(8);
  const second = await run(db);
  assert.ok(second.version! > first.version!);
  assert.equal(await count(db, "lps_plots"), 8);
  assert.equal(await count(db, "lps_pictures"), 0);
  assert.equal((await currentCopy(db))?.id, second.version);
});

test("R1.8 empty optional layers are fine, and are not queried for data", async () => {
  const db = await fresh();
  const report = await run(db);
  assert.equal(requests.filter((r) => r.path === "BBAS_GISMAP/MapServer/0/query" && r.params.get("returnCountOnly") !== "true").length, 0);
  assert.equal(report.reported.allotted, 0);
  assert.equal(report.counts.allotted, 0);
});

test("R1.11 a dry run checks everything and changes nothing", async () => {
  const db = await fresh();
  const report = await run(db, { dryRun: true });
  assert.equal(report.dryRun, true);
  assert.equal(report.counts.plots, 7);
  assert.equal(await count(db, "lps_plots"), 0);
  assert.equal(await count(db, "lps_sync"), 0, "no run is recorded");
});

test("R2.2 only APCRDA's host is read", async () => {
  const db = await fresh();
  await assert.rejects(syncLps(db, { root, delayMs: 0 }), /Refusing to read from localhost/);
  assert.equal(requests.length, 0);
});

