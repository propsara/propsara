import { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { waitUntil } from "@vercel/functions";
import { z } from "zod";
import type { Db } from "./db.js";
import type { Config } from "./config.js";
import { MISSING_MIGRATIONS, behindIsUnavailable, migrationsState } from "./database.js";
import { HttpError, requireAdmin } from "./http.js";
import { DEFAULT_ROOT, STALE_MINUTES, SyncBusy, SyncError, checkRoot, startRun, syncLps, type SyncOptions } from "./lpsSync.js";
import { currentCopy, fromMerc, toMerc, type Copy } from "./lpsStore.js";
import { blankTile, cssColor, drawsNothing, fillPattern, legendMatcher, renderFrame, RENDER_VERSION, type Bbox } from "./lpsRender.js";

/**
 * LPS plot details, pictures and map tiles, all from PropSara's own copy of APCRDA's layers (spec 2026-12-15-apcrda-local-copy).
 * The copy is made by the sync (`lpsSync.ts`), started by `npm run lps:sync` or by an admin (`apcrdaAdminRouter`, at the
 * end). Visitors' requests never contact APCRDA (R3.1, R6.6).
 *
 * The copy holds no personal data: the sync never requests it (R2).
 */

const SNAP_W = 800, SNAP_H = 600;
/** Pictures nobody has looked at for this long are deleted, and drawn again on demand (R4.5). */
const PICTURE_KEEP_DAYS = 180;
const COPY_CACHE_MS = 60_000;
/** The copy's extent as [[south, west], [north, east]], or null before any plot is copied. */
function extentBounds(copy: Copy): [[number, number], [number, number]] | null {
  const e = copy.counts.extent;
  if (!e) return null;
  const sw = fromMerc(e[0], e[1]), ne = fromMerc(e[2], e[3]);
  const down = (v: number) => Math.floor(v * 1e5) / 1e5, up = (v: number) => Math.ceil(v * 1e5) / 1e5; // outward, so no edge is cut
  return [[down(sw.lat), down(sw.lng)], [up(ne.lat), up(ne.lng)]];
}

/** From 11, where the whole capital region fits a phone screen, the overlay reads as a zoning map (D9). */
export const TILE_ZOOMS = { min: 11, max: 19 } as const;
/**
 * Tiles up to this zoom cover many plots (up to 0.7 s to draw), but there are few of them (46 cover the copy), so
 * the server keeps them in memory. A client that ignores its cache then cannot make the server redraw them.
 */
const MEMORY_TILE_MAX_ZOOM = 13;
const MEMORY_TILES_MAX = 200;
const memoryTiles = new WeakMap<Db, Map<string, Buffer>>();
const NOT_FOUND = "No plot found with that code in APCRDA records";

/** Plot codes look like 13-535-2974-11-C18. Letters, digits and dashes only. */
export function normalizeCode(raw: string): string {
  const code = raw.trim().toUpperCase();
  if (!/^[0-9A-Z-]{6,30}$/.test(code)) throw new HttpError(400, "Enter a plot code like 13-535-2974-11-C18");
  return code;
}

/** A full code has five parts (13-535-2974-11-C18). Fewer parts is a partial code, matched against the end. */
export const isFullCode = (code: string) => code.split("-").length >= 5;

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
  const bbox: Bbox = [cx - hw, cy - hh, cx + hw, cy + hh];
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

// ---------- the copy in force ----------

export interface CopyState { copy: Copy | null; zones: Set<string> }
const copyCache = new WeakMap<Db, { at: number; state: Promise<CopyState> }>();

/** The current copy and the zones its plots use, cached for a minute (design section 9). */
export function copyState(db: Db): Promise<CopyState> {
  const hit = copyCache.get(db);
  if (hit && Date.now() - hit.at < COPY_CACHE_MS) return hit.state;
  const state = (async () => {
    const copy = await currentCopy(db);
    const zones = copy ? new Set((await db.query<{ zone: string }>("SELECT DISTINCT zone FROM lps_plots WHERE zone IS NOT NULL")).rows.map((r) => r.zone)) : new Set<string>();
    return { copy, zones };
  })();
  state.catch(() => copyCache.delete(db));
  copyCache.set(db, { at: Date.now(), state });
  return state;
}
/** Forget the cached copy, after a sync in the same process (tests). */
export const forgetCopy = (db: Db) => void copyCache.delete(db);

/** APCRDA features are on when not switched off and the copy has plots (R6.1, R6.2). */
export async function apcrdaEnabled(db: Db, cfg: Config): Promise<boolean> {
  if (!cfg.apcrdaLookup) return false;
  const { copy } = await copyState(db);
  return !!copy && copy.counts.plots > 0;
}

async function requireCopy(db: Db, cfg: Config): Promise<Copy> {
  const { copy } = await copyState(db);
  if (!cfg.apcrdaLookup || !copy || copy.counts.plots <= 0) throw new HttpError(503, "APCRDA plot lookup is not enabled");
  return copy;
}

// ---------- lookups (R3) ----------

interface PlotRow {
  code: string; code_old: string | null; plot_no: number | null; category: string | null; village: string | null;
  township: number | null; sector: number | null; colony: number | null; block: number | null;
  allotted_sq_yd: number | null; length_ft: number | null; width_ft: number | null;
  nbr_n: string | null; nbr_e: string | null; nbr_s: string | null; nbr_w: string | null;
  rings: [number, number][][]; lat: number; lng: number;
}

/** Allotted lands, burial grounds and water bodies near a point, from the copy (R3.3). */
async function nearby(db: Db, c: { lat: number; lng: number }) {
  const m = toMerc(c.lat, c.lng);
  const k = 1 / Math.cos((c.lat * Math.PI) / 180); // Mercator metres per ground metre
  const r = 1500 * k;
  const { rows } = await db.query<{ layer: string; name: string | null; kind: string | null; geom: { rings?: [number, number][][] } }>(
    `SELECT layer, name, kind, geom FROM lps_features
     WHERE layer IN ('allotted', 'burial', 'water') AND maxx >= $1 AND minx <= $2 AND maxy >= $3 AND miny <= $4 ORDER BY id`,
    [m.x - r, m.x + r, m.y - r, m.y + r]);
  const measured = rows.flatMap((f) => {
    if (!f.geom.rings?.length) return [];
    const d = Math.round(distanceToPolygonM(c.lat, c.lng, f.geom.rings.map((ring) => ring.map(([lat, lng]) => [lng, lat]))));
    return Number.isFinite(d) ? [{ ...f, distanceM: d }] : [];
  });
  const seen = new Set<string>();
  const allocations = measured
    .filter((f) => f.layer === "allotted" && f.name && f.distanceM <= 1500)
    .sort((p, q) => p.distanceM - q.distanceM)
    .filter((f) => (seen.has(f.name!) ? false : (seen.add(f.name!), true)))
    .slice(0, 8)
    .map((f) => ({ name: f.name!, kind: f.kind, distanceM: f.distanceM }));
  const hazards = measured
    .filter((f) => (f.layer === "burial" || f.layer === "water") && f.distanceM <= 1000)
    .map((f) => ({ kind: f.layer === "burial" ? "Burial ground" as const : "Water body" as const, name: f.name, distanceM: f.distanceM }))
    .sort((p, q) => p.distanceM - q.distanceM)
    .slice(0, 5);
  return { allocations, hazards };
}

/** Copy and drawing version, e.g. "4.2". Tile and picture URLs carry it, so browsers fetch again when either changes. */
export const pictureVersion = (copy: Copy) => `${copy.id}.${RENDER_VERSION}`;

function toApcrdaPlot(r: PlotRow, near: Awaited<ReturnType<typeof nearby>>, version: string): ApcrdaPlot {
  const boundary = r.rings[0] ?? [];
  const neighbours = { north: r.nbr_n, east: r.nbr_e, south: r.nbr_s, west: r.nbr_w };
  const sides = roadSides(neighbours);
  const center = { lat: r.lat, lng: r.lng };
  const snapshots = ZOOMS.flatMap((zoom) => {
    const fr = snapshotFrame(boundary, zoom);
    return fr ? [{ zoom, label: ZOOM_LABEL[zoom], path: `/api/apcrda/${r.code}/snapshot?zoom=${zoom}&v=${version}`, width: fr.width, height: fr.height, polygonPx: fr.polygonPx, groundWidthM: fr.groundWidthM }] : [];
  });
  return {
    v: 5,
    plotCode: r.code,
    codeOld: r.code_old,
    plotNo: r.plot_no,
    category: r.category,
    village: r.village,
    township: r.township,
    sector: r.sector,
    colony: r.colony,
    block: r.block,
    allottedSqYd: r.allotted_sq_yd,
    lengthFt: r.length_ft == null ? null : Math.round(r.length_ft * 10) / 10,
    widthFt: r.width_ft == null ? null : Math.round(r.width_ft * 10) / 10,
    neighbours,
    roadSides: sides,
    suggestedFacing: facingFrom(sides),
    allocations: near.allocations,
    hazards: near.hazards,
    boundary,
    center,
    mapsLink: `https://www.google.com/maps?q=${center.lat.toFixed(6)},${center.lng.toFixed(6)}`,
    snapshots,
    source: "APCRDA GIS",
  };
}

/** One plot's details from the copy. `fetchedAt` is when the copy was made (R3.5). Throws 404 for an unknown code (R3.4). */
export async function loadPlot(db: Db, code: string) {
  const { copy } = await copyState(db);
  const row = (await db.query<PlotRow>(
    `SELECT code, code_old, plot_no, category, village, township, sector, colony, block, allotted_sq_yd, length_ft, width_ft,
            nbr_n, nbr_e, nbr_s, nbr_w, rings, lat, lng FROM lps_plots WHERE code = $1`, [code])).rows[0];
  if (!row || !copy) throw new HttpError(404, NOT_FOUND);
  const plot = toApcrdaPlot(row, await nearby(db, { lat: row.lat, lng: row.lng }), pictureVersion(copy));
  return { plot, fetchedAt: copy.finishedAt, cached: true, stale: false };
}

/** Plots whose code contains the given parts, e.g. 2955-7-C18. Several villages can share one, so this returns a short list (R3.2). */
export async function searchCodes(db: Db, q: string): Promise<{ code: string; village: string | null }[]> {
  // q is limited to [0-9A-Z-] by normalizeCode, so it holds no LIKE wildcards; it is passed as a parameter.
  const { rows } = await db.query<{ code: string; village: string | null }>(
    "SELECT code, village FROM lps_plots WHERE code LIKE '%' || $1 || '%' ORDER BY code LIMIT 20", [q]);
  return rows;
}

// ---------- pictures (R4) ----------

const pictureKey = (code: string, zoom: Zoom) => `${code}|${zoom}|r${RENDER_VERSION}`;
const copyDate = (copy: Copy) => new Date(copy.finishedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

type Gate = () => Promise<void>;
const noGate: Gate = async () => {};

/** One plan-view picture: stored if drawn already for this copy, otherwise drawn from the copy and stored. */
export async function loadSnapshot(db: Db, code: string, zoom: Zoom, gate: Gate = noGate): Promise<Buffer> {
  const { copy } = await copyState(db);
  if (!copy) throw new HttpError(404, NOT_FOUND);
  const key = pictureKey(code, zoom);
  const stored = (await db.query<{ png: Uint8Array }>("SELECT png FROM lps_pictures WHERE key = $1 AND sync_id = $2", [key, copy.id])).rows[0];
  if (stored) return Buffer.from(stored.png);

  const row = (await db.query<{ rings: [number, number][][] }>("SELECT rings FROM lps_plots WHERE code = $1", [code])).rows[0];
  if (!row) throw new HttpError(404, NOT_FOUND);
  const frame = snapshotFrame(row.rings[0] ?? [], zoom);
  if (!frame) throw new HttpError(404, "No map picture available for this plot");
  await gate();
  const png = await renderFrame(db, {
    bbox: frame.bbox, width: frame.width, height: frame.height,
    plotNumbers: zoom === "near", names: true, transparent: false, legend: copy.legend,
    credit: `Drawn by PropSara from APCRDA LPS records, copy of ${copyDate(copy)}`,
  });
  await db.query(
    `INSERT INTO lps_pictures (key, png, sync_id, drawn_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (key) DO UPDATE SET png = EXCLUDED.png, sync_id = EXCLUDED.sync_id, drawn_at = now()`, [key, png, copy.id]);
  return png;
}

/** Deletes pictures from older copies and ones drawn long ago (R4.5). */
export async function pruneApcrda(db: Db): Promise<void> {
  const { copy } = await copyState(db);
  // Old, from an earlier copy, or drawn by an earlier version of the renderer.
  await db.query(`DELETE FROM lps_pictures WHERE drawn_at < now() - interval '${PICTURE_KEEP_DAYS} days' OR sync_id <> $1 OR key NOT LIKE $2`,
    [copy?.id ?? -1, `%|r${RENDER_VERSION}`]);
}

/**
 * Draws a plot's three pictures ahead of time, so the first visitor never waits.
 * Best effort: failures are ignored and the budget stops it from holding up the caller.
 */
export async function warmApcrda(db: Db, cfg: Config, rawCode: string, budgetMs = 15000): Promise<void> {
  if (!rawCode) return;
  let code: string;
  try { code = normalizeCode(rawCode); } catch { return; }
  try { if (!(await apcrdaEnabled(db, cfg))) return; } catch { return; }
  const work = (async () => {
    try { for (const zoom of ZOOMS) await loadSnapshot(db, code, zoom); }
    catch { /* best effort: the pictures are drawn on demand instead */ }
    try { await pruneApcrda(db); } catch { /* housekeeping only */ }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise<void>((ok) => { timer = setTimeout(ok, budgetMs); })]);
  clearTimeout(timer);
}

/** Admin "Redraw pictures": forgets a plot's pictures and draws them again from the copy (R6.5). */
export async function refreshApcrda(db: Db, cfg: Config, rawCode: string): Promise<void> {
  const code = normalizeCode(rawCode);
  await db.query("DELETE FROM lps_pictures WHERE key LIKE $1", [`${code}|%`]);
  await warmApcrda(db, cfg, code, 25000);
}

/** For the Admin page (R6.4). */
// ---------- map tiles (R5) ----------
const WORLD = 20037508.342789244;

/** The Web Mercator box of a standard 256-pixel map tile. */
export function tileBbox(z: number, x: number, y: number): Bbox {
  const size = (2 * WORLD) / 2 ** z;
  const minx = -WORLD + x * size, maxy = WORLD - y * size;
  return [minx, maxy - size, minx + size, maxy];
}

// ---------- routes ----------

export function apcrdaRouter(db: Db, cfg: Config) {
  const r = Router();
  type Mw = (q: Request, s: Response, n: NextFunction) => void;
  const pass: Mw = (_q, _s, n) => n();
  const limited = (windowMs: number, limit: number, message: string): Mw => cfg.rateLimit
    ? rateLimit({ windowMs, limit, standardHeaders: true, legacyHeaders: false, handler: (_q, _s, next) => next(new HttpError(429, message)) }) as Mw
    : pass;
  // Lookups, searches and first drawings of a picture share one budget, which makes copying our copy slow (R3.6, R9.4).
  const lookupLimiter = limited(60 * 60 * 1000, 300, "Too many lookups. Please try again later.");
  // Tiles skip the general API limit and get their own, more generous one (R5.6).
  const tileLimiter = limited(10 * 60 * 1000, 3000, "Too many map tiles. Please try again in a few minutes.");
  const gate = (req: Request, res: Response): Gate => () => new Promise<void>((ok, fail) => lookupLimiter(req, res, (e) => (e ? fail(e) : ok())));

  // R6.3: no APCRDA service URLs here; the browser only ever talks to us.
  r.get("/status", async (_req, res) => {
    const { copy, zones } = await copyState(db);
    const enabled = cfg.apcrdaLookup && !!copy && copy.counts.plots > 0;
    if (!enabled || !copy) return void res.json({ enabled: false, copiedAt: null, plots: 0, version: null, tiles: null, legend: [] });
    // Only the zones present in the copy, in the LPS legend's order and with its labels and colours (R5.7, R7.5),
    // leaving out zones that are drawn as nothing (D12).
    const match = legendMatcher(copy.legend);
    const used = new Set([...zones].map((z) => match(z)).filter(Boolean));
    res.json({
      enabled,
      copiedAt: copy.finishedAt,
      plots: copy.counts.plots,
      version: pictureVersion(copy), // for picture URLs (&v=), so browsers do not show a picture from an older copy or drawing
      tiles: {
        url: `/api/apcrda/tiles/{z}/{x}/{y}.png?v=${pictureVersion(copy)}`, minZoom: TILE_ZOOMS.min, maxZoom: TILE_ZOOMS.max,
        bounds: extentBounds(copy), // so maps ask only for tiles with plots on them
      },
      legend: copy.legend.filter((e) => used.has(e) && !drawsNothing(e)).map((e) => {
        const p = fillPattern(e.fillStyle);
        return { label: e.label, fill: p === "none" ? null : cssColor(e.fill), outline: cssColor(e.outline), hatch: p === "none" ? null : p };
      }),
    });
  });

  r.get("/tiles/:z/:x/:y.png", tileLimiter, async (req, res) => {
    const [z, x, y] = [req.params.z, req.params.x, req.params.y].map((v) => (/^\d{1,7}$/.test(String(v)) ? Number(v) : NaN));
    if (!(z >= TILE_ZOOMS.min && z <= TILE_ZOOMS.max) || !(x >= 0 && x < 2 ** z) || !(y >= 0 && y < 2 ** z)) throw new HttpError(404, "Not found");
    const copy = await requireCopy(db, cfg);
    const bbox = tileBbox(z, x, y);
    const ext = copy.counts.extent;
    const outside = !ext || bbox[2] < ext[0] || bbox[0] > ext[2] || bbox[3] < ext[1] || bbox[1] > ext[3];
    const draw = () => renderFrame(db, { bbox, width: 256, height: 256, plotNumbers: false, names: false, transparent: true, legend: copy.legend });
    let png: Buffer;
    if (outside) png = blankTile();
    else if (z > MEMORY_TILE_MAX_ZOOM) png = await draw();
    else {
      const kept = memoryTiles.get(db) ?? memoryTiles.set(db, new Map()).get(db)!;
      const key = `${copy.id}.${RENDER_VERSION}/${z}/${x}/${y}`;
      png = kept.get(key) ?? await draw();
      if (!kept.has(key)) {
        if (kept.size >= MEMORY_TILES_MAX) kept.delete(kept.keys().next().value!); // oldest first
        kept.set(key, png);
      }
    }
    // Browsers may keep tiles; shared caches may not (R5.4, R9.2). A new copy or a new drawing gets new URLs (?v=).
    res.set({ "content-type": "image/png", "cache-control": "private, max-age=604800, immutable", "x-content-type-options": "nosniff" });
    res.send(png);
  });

  // Search by the last parts of a code (e.g. 2955-7-C18). Returns the matching full codes to choose from.
  r.get("/search", lookupLimiter, async (req, res) => {
    await requireCopy(db, cfg);
    const q = normalizeCode(String(req.query.q ?? ""));
    if (isFullCode(q)) return void res.json({ matches: [{ code: q, village: null }] });
    if (q.split("-").filter(Boolean).length < 2) throw new HttpError(400, "Enter at least the last two parts of the code, like 2955-7-C18");
    res.json({ matches: await searchCodes(db, q) });
  });

  const sendPng = (res: Response, png: Buffer) => {
    res.set({ "content-type": "image/png", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" });
    res.send(png);
  };

  // Picture by listing number, for plots whose owner keeps the plot number private. Only the wide view is served for those:
  // the close-up view prints plot numbers. The code is looked up here and never sent to the browser (R4.4).
  r.get("/plot/:id/snapshot", async (req, res) => {
    await requireCopy(db, cfg);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, "Invalid id");
    const row = (await db.query("SELECT plot_code, hide_plot_code FROM plots WHERE id = $1 AND status = 'approved'", [id])).rows[0];
    if (!row?.plot_code) throw new HttpError(404, "No picture for this plot");
    const asked = z.enum(ZOOMS).default("far").parse(req.query.zoom);
    const zoom = row.hide_plot_code ? "far" : asked;
    sendPng(res, await loadSnapshot(db, normalizeCode(row.plot_code), zoom, gate(req, res)));
  });

  r.get("/:code/snapshot", async (req, res) => {
    await requireCopy(db, cfg);
    const code = normalizeCode(String(req.params.code));
    const zoom = z.enum(ZOOMS).default("near").parse(req.query.zoom);
    sendPng(res, await loadSnapshot(db, code, zoom, gate(req, res)));
  });

  r.get("/:code", lookupLimiter, async (req, res) => {
    await requireCopy(db, cfg);
    res.json(await loadPlot(db, normalizeCode(String(req.params.code))));
  });

  return r;
}

// ---------- for admins: the copy and its update runs (spec 2026-12-22-admin-system-page, R2) ----------
//
//   GET  /api/admin/apcrda                 the copy and its stored pictures
//   GET  /api/admin/apcrda/runs?limit=10   sync runs, newest first
//   POST /api/admin/apcrda/runs            start a sync; it carries on after the response

/** Keeps work going after the response. On Vercel that is waitUntil; elsewhere the promise just runs (D2). */
export type Background = (work: Promise<unknown>) => void;
const onVercel: Background = (work) => { waitUntil(work); };

/** Only tests change these: a fake APCRDA on localhost, no pauses. */
export type SyncTestOptions = Pick<SyncOptions, "allowedHosts" | "delayMs" | "retryBaseMs">;

export type RunOutcome = "updated" | "failed" | "stopped" | "running";
export interface RunView {
  id: number; startedAt: string; finishedAt: string | null; seconds: number | null; outcome: RunOutcome;
  plots: number | null; startedFrom: string; startedBy: string | null; error: string | null;
}

export async function listRuns(db: Db, limit: number): Promise<RunView[]> {
  const rows = (await db.query<{
    id: number; started_at: Date; finished_at: Date | null; ok: boolean; error: string | null; error_kind: string | null;
    started_from: string; plots: string | null; started_by: string | null; stale: boolean;
  }>(
    `SELECT s.id, s.started_at, s.finished_at, s.ok, s.error, s.error_kind, s.started_from, s.counts->>'plots' AS plots,
            u.name AS started_by, (s.finished_at IS NULL AND s.started_at < now() - make_interval(mins => $1::int)) AS stale
     FROM lps_sync s LEFT JOIN users u ON u.id = s.started_by
     ORDER BY s.id DESC LIMIT $2`, [STALE_MINUTES, limit])).rows;
  return rows.map((r) => {
    const outcome: RunOutcome = r.ok ? "updated"
      : !r.finished_at ? (r.stale ? "stopped" : "running") // R2.5: long unfinished means the function running it is gone
        : r.error_kind === "stopped" ? "stopped" : "failed";
    const started = new Date(r.started_at);
    return {
      id: r.id,
      startedAt: started.toISOString(),
      finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null,
      seconds: r.finished_at ? Math.round((new Date(r.finished_at).getTime() - started.getTime()) / 1000) : null,
      outcome,
      plots: r.ok && r.plots != null ? Number(r.plots) : null,
      startedFrom: r.started_from,
      startedBy: r.started_by,
      error: outcome === "stopped" && !r.finished_at ? "Stopped before it finished." : r.error,
    };
  });
}

export function apcrdaAdminRouter(db: Db, cfg: Config, deps: { background?: Background; sync?: SyncTestOptions } = {}) {
  const background = deps.background ?? onVercel;
  const r = Router();
  r.use(requireAdmin);

  r.get("/", async (_req, res) => {
    const copy = await currentCopy(db); // not the copy cache: a finished run shows at once on any instance
    const pics = (await db.query<{ n: number; b: number }>(
      "SELECT count(*)::int AS n, coalesce(sum(octet_length(png)), 0)::float8 AS b FROM lps_pictures")).rows[0];
    res.json({
      copy: copy ? { copiedAt: copy.finishedAt, plots: copy.counts.plots, codes: copy.counts.codes } : null,
      pictures: { count: pics.n, megabytes: Math.round((pics.b / 1e6) * 10) / 10 }, // R2.10
    });
  });

  const runsQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) });
  r.get("/runs", async (req, res) => {
    const { limit } = runsQuery.parse(req.query);
    res.json(await listRuns(db, limit));
  });

  // Starting an update creates a run (D8). It answers at once; the sync carries on after the response (R2.2, D2).
  r.post("/runs", async (req, res) => {
    if ((await migrationsState(db)).missing.length) throw new HttpError(409, MISSING_MIGRATIONS); // R2.11
    let root: string;
    try { root = checkRoot(cfg.apcrdaGisRoot ?? DEFAULT_ROOT, deps.sync?.allowedHosts); } // before the run is recorded, so a bad setting leaves no run behind
    catch (e) { throw new HttpError(500, (e as Error).message); }
    let runId: number;
    try { runId = await startRun(db, { source: root, startedFrom: "admin", startedBy: req.user!.id }); }
    catch (e) { if (e instanceof SyncBusy) throw new HttpError(409, e.message); throw e; } // R2.3
    const tag = `[APCRDA sync ${runId}]`;
    background(
      syncLps(db, { ...deps.sync, root, runId, log: (line) => console.log(`${tag} ${line}`) })
        .catch((e) => console.error(tag, e instanceof SyncError ? e.message : e)) // recorded in the run row by syncLps
        .finally(() => forgetCopy(db)));
    res.status(202).json({ id: runId });
  });

  r.use(behindIsUnavailable);
  return r;
}
