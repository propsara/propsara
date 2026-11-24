import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { Db } from "./db.js";
import type { Config } from "./config.js";
import { HttpError } from "./http.js";

/**
 * Look up an LPS plot by code in APCRDA's public GIS map service.
 *
 * Only these fields are ever requested. The plot layer also holds the farmer's name (farmer_n)
 * and registration codes; they are deliberately NOT requested, stored or returned.
 */
const OUT_FIELDS = [
  "plot_code", "plot_code_old", "plot_no", "plot_categ", "alloted_ex", "polylength", "polywidth", "village", "lpsvillage",
  "sector", "colony", "block", "township", "regcode_n", "regcode_e", "regcode_s", "regcode_w",
].join(",");

/** Other layers of the same service, used for context (none of them hold personal data). */
const LAYER_ALLOCATED = 0, LAYER_ROADS = 2, LAYER_BURIAL = 3, LAYER_WATER = 4;
const CACHE_VERSION = 4;
/** Bump when the wider picture frames change, so older cached pictures are not reused. */
const WIDE_FRAME_VERSION = 2;
/** How long a stored copy counts as fresh. After that we refetch, but keep serving the old copy if APCRDA is down. */
const PLOT_FRESH_DAYS = 7;
const SNAPSHOT_FRESH_DAYS = 30;
/** Copies nobody has refreshed for this long are deleted, so storage stays bounded. */
const PLOT_KEEP_DAYS = 90;
const SNAPSHOT_KEEP_DAYS = 180;
const TIMEOUT_MS = 8000;
const SNAP_W = 800, SNAP_H = 600;

/** Plot codes look like 13-535-2974-11-C18. Letters, digits and dashes only. */
export function normalizeCode(raw: string): string {
  const code = raw.trim().toUpperCase();
  if (!/^[0-9A-Z-]{6,30}$/.test(code)) throw new HttpError(400, "Enter a plot code like 13-535-2974-11-C18");
  return code;
}

/** A full code has five parts (13-535-2974-11-C18). Fewer parts is a partial code, matched against the end. */
export const isFullCode = (code: string) => code.split("-").length >= 5;

const num = z.number().nullable().optional();
const str = z.string().nullable().optional();
const ring = z.array(z.array(z.number()).min(2));
const geometry = z.object({ rings: z.array(ring) }).nullable().optional();

const plotFeature = z.object({
  attributes: z.object({
    plot_code: z.string(), plot_code_old: str, plot_no: num, plot_categ: str, alloted_ex: num, polylength: num, polywidth: num,
    village: str, lpsvillage: str, sector: num, colony: num, block: num, township: num,
    regcode_n: str, regcode_e: str, regcode_s: str, regcode_w: str,
  }),
  geometry,
});
const plotResponse = z.object({ features: z.array(plotFeature).optional(), error: z.unknown().optional() });
const contextResponse = z.object({
  features: z.array(z.object({ attributes: z.record(z.string(), z.unknown()), geometry })).optional(), error: z.unknown().optional(),
});

type Direction = "North" | "East" | "South" | "West";
export interface ApcrdaPlot {
  v: number;
  plotCode: string;
  codeOld: string | null;
  plotNo: number | null;
  category: string | null;
  village: string | null;
  township: number | null;
  sector: number | null;
  colony: number | null;
  block: number | null;
  allottedSqYd: number | null;
  lengthFt: number | null;
  widthFt: number | null;
  neighbours: { north: string | null; east: string | null; south: string | null; west: string | null };
  /** Sides whose neighbour is a road, with the width when the record gives it (for example "15.6 mtr Road"). */
  roadSides: { direction: Direction; label: string; widthM: number | null }[];
  suggestedFacing: string | null;
  allocations: { name: string; kind: string | null; distanceM: number }[];
  hazards: { kind: "Burial ground" | "Water body"; name: string | null; distanceM: number }[];
  boundary: [number, number][]; // [lat, lng]
  center: { lat: number; lng: number } | null;
  mapsLink: string | null;
  /** Close, medium and wide pictures of the area; the plot outline is given in picture pixels. */
  snapshots: { zoom: Zoom; label: string; path: string; width: number; height: number; polygonPx: [number, number][]; groundWidthM: number }[];
  source: "APCRDA GIS";
}

// ---------- geometry helpers ----------
const R = 6378137;
const toMerc = (lat: number, lng: number) => ({ x: (lng * Math.PI * R) / 180, y: Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * R });

export const ZOOMS = ["near", "medium", "far"] as const;
export type Zoom = (typeof ZOOMS)[number];
const ZOOM_LABEL: Record<Zoom, string> = { near: "Close", medium: "Medium", far: "Wide" };
/** Half-width of the picture in metres for the wider views (the close view fits the plot). */
const ZOOM_HALF_WIDTH_M: Record<Exclude<Zoom, "near">, number> = { medium: 750, far: 3000 };

/** Picture frame (Web Mercator) around a plot, plus the plot outline in picture pixels. */
export function snapshotFrame(boundary: [number, number][], zoom: Zoom = "near") {
  if (boundary.length < 3) return null;
  const pts = boundary.map(([lat, lng]) => toMerc(lat, lng));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const side = Math.max(maxX - minX, maxY - minY);
  // Close view: small plots still show their surroundings. Wider views use fixed distances.
  const hw = zoom === "near" ? Math.min(250, Math.max(70, side * 2.2)) : ZOOM_HALF_WIDTH_M[zoom];
  const hh = (hw * SNAP_H) / SNAP_W;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const bbox: [number, number, number, number] = [cx - hw, cy - hh, cx + hw, cy + hh];
  const polygonPx = pts.map((p) => [
    Math.round(((p.x - bbox[0]) / (bbox[2] - bbox[0])) * SNAP_W * 10) / 10,
    Math.round(((bbox[3] - p.y) / (bbox[3] - bbox[1])) * SNAP_H * 10) / 10,
  ] as [number, number]);
  const groundWidthM = Math.round((bbox[2] - bbox[0]) * Math.cos((boundary[0][0] * Math.PI) / 180));
  return { bbox, width: SNAP_W, height: SNAP_H, polygonPx, groundWidthM };
}

/** Distance in metres from a point to a polygon (0 if inside). Rings are [lng, lat]. */
export function distanceToPolygonM(lat0: number, lng0: number, rings: number[][][]): number {
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320, ky = 110574;
  const proj = (r: number[][]) => r.map(([lng, lat]) => [(lng - lng0) * kx, (lat - lat0) * ky] as [number, number]);
  let best = Infinity;
  for (const r of rings) {
    const p = proj(r);
    let inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      if ((p[i][1] > 0) !== (p[j][1] > 0) && 0 < ((p[j][0] - p[i][0]) * (0 - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
    }
    if (inside) return 0;
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i], [bx, by] = p[i + 1];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (-ax * dx - ay * dy) / len2));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
  }
  return best;
}

// ---------- reading the service ----------
const layerUrl = (base: string) => {
  const m = /^(.*)\/(\d+)\/?$/.exec(base);
  if (!m) throw new Error("APCRDA_BASE must end with /<layer id>");
  return { service: m[1], layerId: Number(m[2]) };
};

async function getJson(url: URL): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" } });
  if (!res.ok) throw new HttpError(502, "APCRDA's map service returned an error. Try again later.");
  return res.json();
}

async function nearbyFeatures(service: string, layer: number, fields: string, c: { lat: number; lng: number }, radiusM: number) {
  const url = new URL(`${service}/${layer}/query`);
  url.search = new URLSearchParams({
    geometry: `${c.lng},${c.lat}`, geometryType: "esriGeometryPoint", inSR: "4326", distance: String(radiusM), units: "esriSRUnit_Meter",
    spatialRel: "esriSpatialRelIntersects", outFields: fields, returnGeometry: "true", outSR: "4326", maxAllowableOffset: "0.00003",
    resultRecordCount: "50", f: "json",
  }).toString();
  const parsed = contextResponse.safeParse(await getJson(url));
  if (!parsed.success || parsed.data.error) throw new Error("unexpected answer");
  return (parsed.data.features ?? []).map((f) => ({
    attrs: f.attributes,
    distanceM: f.geometry?.rings ? Math.round(distanceToPolygonM(c.lat, c.lng, f.geometry.rings)) : Infinity,
  })).filter((f) => Number.isFinite(f.distanceM));
}

const clean = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const PLOT_CODE_LIKE = /^\d{2}-[\d-]+-[A-Za-z]\d+$/;

function roadSides(n: ApcrdaPlot["neighbours"]): ApcrdaPlot["roadSides"] {
  const out: ApcrdaPlot["roadSides"] = [];
  for (const [direction, key] of [["North", "north"], ["East", "east"], ["South", "south"], ["West", "west"]] as const) {
    const v = n[key];
    if (!v || PLOT_CODE_LIKE.test(v.trim()) || !/road|street|lane|\bmtrs?\b/i.test(v)) continue;
    const w = /(\d+(?:\.\d+)?)\s*(?:mtrs?|m|metres?|meters?)\b/i.exec(v);
    out.push({ direction, label: v.trim(), widthM: w ? Number(w[1]) : null });
  }
  return out;
}

function facingFrom(sides: ApcrdaPlot["roadSides"]): string | null {
  if (!sides.length) return null;
  const d = new Set(sides.map((s) => s.direction));
  if (sides.length === 2) {
    if (d.has("North") && d.has("East")) return "North-East";
    if (d.has("North") && d.has("West")) return "North-West";
    if (d.has("South") && d.has("East")) return "South-East";
    if (d.has("South") && d.has("West")) return "South-West";
  }
  return [...sides].sort((a, b) => (b.widthM ?? 0) - (a.widthM ?? 0))[0].direction;
}

/** One plot from the plot layer, with the given fields and its outline. Throws clear HttpErrors. */
async function queryPlot(base: string, code: string, outFields: string) {
  const { service, layerId } = layerUrl(base);
  const url = new URL(`${service}/${layerId}/query`);
  // The code is validated to [0-9A-Z-] so it cannot break out of the quoted SQL string.
  url.search = new URLSearchParams({
    where: `plot_code='${code}'`, outFields, returnGeometry: "true", outSR: "4326", resultRecordCount: "1", f: "json",
  }).toString();

  let json: unknown;
  try { json = await getJson(url); }
  catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(504, "APCRDA's map service did not respond. Try again later.");
  }
  const parsed = plotResponse.safeParse(json);
  if (!parsed.success || parsed.data.error) throw new HttpError(502, "APCRDA's map service returned an unexpected answer.");
  const f = parsed.data.features?.[0];
  if (!f) throw new HttpError(404, "No plot found with that code in APCRDA records");
  return f;
}

/** Plots whose code contains the given last parts, e.g. 2955-7-C18 (the same match APCRDA's own search uses). Several villages can share one, so this returns a short list. */
export async function searchCodes(base: string, suffix: string): Promise<{ code: string; village: string | null }[]> {
  const { service, layerId } = layerUrl(base);
  const url = new URL(`${service}/${layerId}/query`);
  // The suffix is validated to [0-9A-Z-], so it cannot break out of the quoted SQL string.
  url.search = new URLSearchParams({
    where: `UPPER(plot_code) LIKE '%${suffix}%'`, outFields: "plot_code,village", returnGeometry: "false", resultRecordCount: "20", f: "json",
  }).toString();
  let json: unknown;
  try { json = await getJson(url); }
  catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(504, "APCRDA's map service did not respond. Try again later.");
  }
  const parsed = plotResponse.safeParse(json);
  if (!parsed.success || parsed.data.error) throw new HttpError(502, "APCRDA's map service returned an unexpected answer.");
  return (parsed.data.features ?? []).map((f) => ({ code: f.attributes.plot_code, village: (f.attributes.village as string | null | undefined) ?? null }));
}

/** The service gives [lng, lat]; we use [lat, lng]. */
const outline = (f: { geometry?: { rings: number[][][] } | null }) => (f.geometry?.rings?.[0] ?? []).map((p) => [p[1], p[0]] as [number, number]);

/** Just the plot outline: one small request, used for thumbnails so they don't trigger the full lookup. */
export async function fetchBoundary(base: string, code: string): Promise<[number, number][]> {
  return outline(await queryPlot(base, code, "plot_code"));
}

export async function fetchPlot(base: string, code: string): Promise<ApcrdaPlot> {
  const { service } = layerUrl(base);
  const f = await queryPlot(base, code, OUT_FIELDS);

  const a = f.attributes;
  const boundary = outline(f);
  const pts = boundary.length > 1 ? boundary.slice(0, -1) : boundary; // the last point repeats the first
  const center = pts.length
    ? { lat: pts.reduce((s, p) => s + p[0], 0) / pts.length, lng: pts.reduce((s, p) => s + p[1], 0) / pts.length }
    : null;
  const neighbours = { north: a.regcode_n ?? null, east: a.regcode_e ?? null, south: a.regcode_s ?? null, west: a.regcode_w ?? null };
  const sides = roadSides(neighbours);

  // Context from other layers. If any of it fails the plot itself is still returned.
  let allocations: ApcrdaPlot["allocations"] = [], hazards: ApcrdaPlot["hazards"] = [];
  if (center) {
    const [al, bu, wa] = await Promise.allSettled([
      nearbyFeatures(service, LAYER_ALLOCATED, "label,type", center, 1500),
      nearbyFeatures(service, LAYER_BURIAL, "descr,village", center, 1000),
      nearbyFeatures(service, LAYER_WATER, "remarks,village", center, 1000),
    ]);
    if (al.status === "fulfilled") {
      const seen = new Set<string>();
      allocations = al.value
        .map((x) => ({ name: clean(x.attrs.label), kind: clean(x.attrs.type), distanceM: x.distanceM }))
        .filter((x): x is { name: string; kind: string | null; distanceM: number } => !!x.name)
        .sort((p, q) => p.distanceM - q.distanceM)
        .filter((x) => (seen.has(x.name) ? false : (seen.add(x.name), true)))
        .slice(0, 8);
    }
    const hz = (r: PromiseSettledResult<Awaited<ReturnType<typeof nearbyFeatures>>>, kind: "Burial ground" | "Water body", key: string) =>
      r.status === "fulfilled" ? r.value.map((x) => ({ kind, name: clean(x.attrs[key]), distanceM: x.distanceM })) : [];
    hazards = [...hz(bu, "Burial ground", "descr"), ...hz(wa, "Water body", "remarks")].sort((p, q) => p.distanceM - q.distanceM).slice(0, 5);
  }

  const snapshots = ZOOMS.flatMap((zoom) => {
    const fr = snapshotFrame(boundary, zoom);
    return fr ? [{ zoom, label: ZOOM_LABEL[zoom], path: `/api/apcrda/${a.plot_code}/snapshot?zoom=${zoom}`, width: fr.width, height: fr.height, polygonPx: fr.polygonPx, groundWidthM: fr.groundWidthM }] : [];
  });
  return {
    v: CACHE_VERSION,
    plotCode: a.plot_code,
    codeOld: clean(a.plot_code_old),
    plotNo: a.plot_no ?? null,
    category: a.plot_categ ?? null,
    village: a.lpsvillage ?? a.village ?? null,
    township: a.township ?? null,
    sector: a.sector ?? null,
    colony: a.colony ?? null,
    block: a.block ?? null,
    allottedSqYd: a.alloted_ex ?? null,
    lengthFt: a.polylength == null ? null : Math.round(a.polylength * 10) / 10,
    widthFt: a.polywidth == null ? null : Math.round(a.polywidth * 10) / 10,
    neighbours,
    roadSides: sides,
    suggestedFacing: facingFrom(sides),
    allocations,
    hazards,
    boundary,
    center,
    mapsLink: center ? `https://www.google.com/maps?q=${center.lat.toFixed(6)},${center.lng.toFixed(6)}` : null,
    snapshots,
    source: "APCRDA GIS",
  };
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The plan view APCRDA draws for the frame: all plots with their codes, roads and allotted lands. */
export async function fetchSnapshot(base: string, bbox: [number, number, number, number]): Promise<Buffer> {
  const { service, layerId } = layerUrl(base);
  const url = new URL(`${service}/export`);
  url.search = new URLSearchParams({
    bbox: bbox.join(","), bboxSR: "3857", imageSR: "3857", size: `${SNAP_W},${SNAP_H}`, dpi: "96", format: "png", transparent: "false",
    layers: `show:${LAYER_ALLOCATED},${LAYER_ROADS},${layerId}`, f: "image",
  }).toString();
  let buf: Buffer;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS * 2) });
    if (!res.ok) throw new HttpError(502, "APCRDA's map service returned an error. Try again later.");
    buf = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(504, "APCRDA's map service did not respond. Try again later.");
  }
  if (buf.length < 100 || buf.length > 2_000_000 || !buf.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new HttpError(502, "APCRDA's map service returned an unexpected image.");
  }
  return buf;
}

type Gate = () => Promise<void>;
const noGate: Gate = async () => {};
const isNotFound = (e: unknown) => e instanceof HttpError && e.status === 404;
const snapshotKey = (code: string, zoom: Zoom) => (zoom === "near" ? code : `${code}|${zoom}|w${WIDE_FRAME_VERSION}`); // close views keep the original key

/** The plot's details: from our stored copy when fresh, otherwise from APCRDA (and stored). */
export async function loadPlot(db: Db, cfg: Config, code: string, gate: Gate = noGate) {
  const row = (await db.query(
    `SELECT data, fetched_at, fetched_at > now() - interval '${PLOT_FRESH_DAYS} days' AS fresh FROM apcrda_cache WHERE code = $1`, [code])).rows[0];
  const usable = row?.data?.v === CACHE_VERSION;
  if (usable && row.fresh) return { plot: row.data as ApcrdaPlot, fetchedAt: row.fetched_at as string, cached: true, stale: false };
  try {
    await gate();
    const plot = await fetchPlot(cfg.apcrdaBase, code);
    await db.query(
      `INSERT INTO apcrda_cache (code, data, fetched_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (code) DO UPDATE SET data = EXCLUDED.data, fetched_at = now()`, [code, JSON.stringify(plot)]);
    return { plot, fetchedAt: new Date().toISOString(), cached: false, stale: false };
  } catch (e) {
    // APCRDA is down or we are rate limited: an older copy is better than an error. "Not found" is a real answer.
    if (usable && !isNotFound(e)) return { plot: row.data as ApcrdaPlot, fetchedAt: row.fetched_at as string, cached: true, stale: true };
    throw e;
  }
}

/** One plan-view picture: from our stored copy when fresh, otherwise from APCRDA (and stored). */
export async function loadSnapshot(db: Db, cfg: Config, code: string, zoom: Zoom, gate: Gate = noGate): Promise<Buffer> {
  const key = snapshotKey(code, zoom);
  const row = (await db.query(
    `SELECT png, octet_length(png) AS len, fetched_at > now() - interval '${SNAPSHOT_FRESH_DAYS} days' AS fresh,
            fetched_at > now() - interval '1 day' AS recent FROM apcrda_snapshots WHERE code = $1`, [key])).rows[0];
  // An empty picture is a remembered "not found" (kept for a day) so unknown codes don't keep hitting APCRDA.
  if (row && row.len === 0 && row.recent) throw new HttpError(404, "No plot found with that code in APCRDA records");
  if (row && row.len > 0 && row.fresh) return Buffer.from(row.png);

  const save = (png: Buffer) => db.query(
    `INSERT INTO apcrda_snapshots (code, png, fetched_at) VALUES ($1, $2, now())
     ON CONFLICT (code) DO UPDATE SET png = EXCLUDED.png, fetched_at = now()`, [key, png]);
  try {
    await gate();
    // The outline comes from our stored plot record if we have one; otherwise one small request for just the outline.
    const stored = (await db.query("SELECT data FROM apcrda_cache WHERE code = $1", [code])).rows[0];
    let boundary: [number, number][];
    try { boundary = stored?.data?.boundary ?? (await fetchBoundary(cfg.apcrdaBase, code)); }
    catch (e) { if (isNotFound(e)) await save(Buffer.alloc(0)); throw e; }
    const frame = snapshotFrame(boundary, zoom);
    if (!frame) throw new HttpError(404, "No map picture available for this plot");
    const png = await fetchSnapshot(cfg.apcrdaBase, frame.bbox);
    await save(png);
    return png;
  } catch (e) {
    if (row && row.len > 0 && !isNotFound(e)) return Buffer.from(row.png); // keep showing the older picture
    throw e;
  }
}

/** Deletes copies nobody has refreshed for months. */
export async function pruneApcrda(db: Db): Promise<void> {
  await db.query(`DELETE FROM apcrda_snapshots WHERE fetched_at < now() - interval '${SNAPSHOT_KEEP_DAYS} days'`);
  await db.query(`DELETE FROM apcrda_cache WHERE fetched_at < now() - interval '${PLOT_KEEP_DAYS} days'`);
}

/**
 * Fetches a plot's details and all three pictures ahead of time, so the first visitor never waits.
 * Best effort: failures are ignored and the budget stops it from holding up the caller.
 */
export async function warmApcrda(db: Db, cfg: Config, rawCode: string, budgetMs = 15000): Promise<void> {
  if (!cfg.apcrdaLookup || !rawCode) return;
  let code: string;
  try { code = normalizeCode(rawCode); } catch { return; }
  const work = (async () => {
    try {
      await loadPlot(db, cfg, code);
      for (const zoom of ZOOMS) await loadSnapshot(db, cfg, code, zoom);
    } catch { /* best effort: the pictures load on demand instead */ }
    try { await pruneApcrda(db); } catch { /* housekeeping only */ }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>((ok) => { timer = setTimeout(ok, budgetMs); })]);
  clearTimeout(timer);
}

/** Forgets what we stored for a plot and fetches it again (for when APCRDA has changed its records). */
export async function refreshApcrda(db: Db, cfg: Config, rawCode: string): Promise<void> {
  const code = normalizeCode(rawCode);
  await db.query("DELETE FROM apcrda_snapshots WHERE code = $1 OR code LIKE $2", [code, `${code}|%`]);
  await db.query("DELETE FROM apcrda_cache WHERE code = $1", [code]);
  await warmApcrda(db, cfg, code, 25000);
}

export function apcrdaRouter(db: Db, cfg: Config) {
  const r = Router();
  // Only requests that actually call APCRDA are limited; anything served from our stored copies is free.
  const limiter = cfg.rateLimit
    ? rateLimit({
      windowMs: 60 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false,
      handler: (_req, _res, next) => next(new HttpError(429, "Too many lookups. Please try again later.")),
    })
    : (_q: unknown, _s: unknown, n: () => void) => n();
  const throttle = (req: Request, res: Response): Gate => () =>
    new Promise<void>((ok, fail) => (limiter as (q: Request, s: Response, n: (e?: unknown) => void) => void)(req, res, (e) => (e ? fail(e) : ok())));

  // The map service URL is public; the browser uses it to draw the LPS plot layer.
  const layer = /^(.*)\/(\d+)\/?$/.exec(cfg.apcrdaBase);
  r.get("/status", (_req, res) => res.json({
    enabled: cfg.apcrdaLookup,
    ...(layer && { mapService: layer[1], layerId: Number(layer[2]) }),
  }));
  const enabled = () => { if (!cfg.apcrdaLookup) throw new HttpError(503, "APCRDA plot lookup is not enabled"); };

  // Search by the last parts of a code (e.g. 2955-7-C18). Returns the matching full codes to choose from.
  r.get("/search", async (req, res) => {
    enabled();
    const q = normalizeCode(String(req.query.q ?? ""));
    if (isFullCode(q)) return res.json({ matches: [{ code: q, village: null }] });
    if (q.split("-").filter(Boolean).length < 2) throw new HttpError(400, "Enter at least the last two parts of the code, like 2955-7-C18");
    await throttle(req, res)();
    res.json({ matches: await searchCodes(cfg.apcrdaBase, q) });
  });

  // Picture by listing number, for plots whose owner keeps the plot number private. Only the wide view is served for those:
  // the close-up and medium views print plot numbers on the map. The code is looked up here and never sent to the browser.
  r.get("/plot/:id/snapshot", async (req, res) => {
    enabled();
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, "Invalid id");
    const row = (await db.query("SELECT plot_code, hide_plot_code FROM plots WHERE id = $1 AND status = 'approved'", [id])).rows[0];
    if (!row?.plot_code) throw new HttpError(404, "No picture for this plot");
    const asked = z.enum(ZOOMS).default("far").parse(req.query.zoom);
    const zoom = row.hide_plot_code ? "far" : asked;
    const png = await loadSnapshot(db, cfg, normalizeCode(row.plot_code), zoom, throttle(req, res));
    res.set({ "content-type": "image/png", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" });
    res.send(png);
  });

  r.get("/:code/snapshot", async (req, res) => {
    enabled();
    const code = normalizeCode(String(req.params.code));
    const zoom = z.enum(ZOOMS).default("near").parse(req.query.zoom);
    const png = await loadSnapshot(db, cfg, code, zoom, throttle(req, res));
    res.set({ "content-type": "image/png", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" });
    res.send(png);
  });

  r.get("/:code", async (req, res) => {
    enabled();
    res.json(await loadPlot(db, cfg, normalizeCode(String(req.params.code)), throttle(req, res)));
  });

  return r;
}
