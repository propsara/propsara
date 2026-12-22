/**
 * A fake of APCRDA's ArcGIS services for tests: the sync's (lpsSync.test.ts) and the admin update's (apcrdaAdmin.test.ts).
 * Tests change `layers` after resetFake() to make APCRDA misbehave, and read `requests` to see what was asked.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { LAYERS } from "./lpsSync.js";

// A fake of APCRDA's ArcGIS services. Like the real one, it returns whatever fields are asked for,
// including the personal ones, so the tests can prove the sync never asks for them.
export const PERSONAL = { farmer_n: "MUST NOT LEAK", aadhar_no: "123412341234", bb_mob_num: "9999999999", bb_address: "SECRET ADDRESS", regcode: "SECRET-REG" };
export const PLOT_FIELDS = [...LAYERS.plots.fields, ...Object.keys(PERSONAL), "lu_desc"];

export interface FakeLayer {
  meta: Record<string, unknown>;
  features: { attributes: Record<string, unknown>; geometry?: unknown }[];
  count?: number;
  failOnce?: Set<number>;
  failAlways?: Set<number>;
}
export let layers: Record<string, FakeLayer>;
export let requests: { path: string; params: URLSearchParams }[];

export const square = (lng: number, lat: number, d = 0.0002) => ({ rings: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]] });
export function plot(i: number, extra: Record<string, unknown> = {}) {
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
export const meta = (name: string, fields: string[], extra: Record<string, unknown> = {}) => ({
  name, geometryType: name === "ROADS_R1" ? "esriGeometryPolyline" : "esriGeometryPolygon", maxRecordCount: 1000, fields: fields.map((f) => ({ name: f })), advancedQueryCapabilities: { supportsPagination: true }, ...extra,
});
export const LEGEND = {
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
export function resetFake(plotCount = 7) {
  layers = {
    "ONLINEGISMAP/MapServer/6": { meta: meta("LPS Village", PLOT_FIELDS, { maxRecordCount: 3, ...structuredClone(LEGEND) }), features: Array.from({ length: plotCount }, (_, i) => plot(i + 1)) },
    "ONLINEGISMAP/MapServer/1": { meta: meta("ROADS_R1", ["objectid", "id", "department"]), features: [{ attributes: { objectid: 1, department: "R&B" }, geometry: { paths: [[[80.45, 16.499], [80.46, 16.499]]] } }] },
    "ONLINEGISMAP/MapServer/2": { meta: meta("BURIALGROUNDS_R1", ["objectid", "village", "descr", "survey_no"]), features: [{ attributes: { objectid: 1, village: "Thullur", descr: "Burial ground" }, geometry: square(80.452, 16.505, 0.001) }] },
    "ONLINEGISMAP/MapServer/3": { meta: meta("WATERBODY_R1", ["objectid", "village", "remarks"]), features: [{ attributes: { objectid: 1, village: "Thullur", remarks: "Tank" }, geometry: square(80.46, 16.51, 0.001) }] },
    "BBAS_GISMAP/MapServer/0": { meta: meta("Allocated Lands", ["objectid", "label", "type"]), features: [] },
  };
  requests = [];
}

/** Answers like APCRDA's ArcGIS server, from `layers`. */
function answer(req: IncomingMessage, res: ServerResponse) {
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
}

/** Starts the fake on a free port. `root` is its service root. `hold(p)` delays every answer until p settles; `hold(null)` stops that. */
export function startFakeArcgis() {
  let gate: Promise<void> | null = null;
  const server = createServer(async (req, res) => {
    if (gate) await gate.catch(() => {});
    answer(req, res);
  }).listen(0);
  const root = `http://localhost:${(server.address() as AddressInfo).port}/svc/APCRDAGIS`;
  return {
    root,
    hold: (until: Promise<void> | null) => { gate = until; },
    close: () => { server.closeAllConnections?.(); server.close(); },
  };
}

resetFake();
