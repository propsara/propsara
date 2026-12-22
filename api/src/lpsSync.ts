/**
 * Copies APCRDA's LPS layers into our database (spec 2026-12-15-apcrda-local-copy: R1, R2).
 *
 *   npm run lps:sync                  copy into DATABASE_URL, or the local embedded database when it is not set
 *   npm run lps:sync -- --dry-run     download and check everything, then change nothing
 *
 * Options: --force (accept a copy much smaller than the current one), --delay MS (pause between requests, default 1000).
 *
 * Only the fields in LAYERS are ever requested. APCRDA's plot layer also holds Aadhaar numbers, names, mobile
 * numbers, addresses and registration details; they are never asked for, stored or logged (R2).
 */
import { z } from "zod";
import type { Db, Tx } from "./db.js";
import { toMerc, type CopyCounts, type LegendEntry } from "./lpsStore.js";
import { MigrationError, migrate, requireMigrated } from "./migrations.js";

export const DEFAULT_ROOT = "https://gis.apcrda.org/server/rest/services/APCRDAGIS";
export const ALLOWED_HOSTS = ["gis.apcrda.org"];

export type LayerKey = "plots" | "roads" | "burial" | "water" | "allotted";
interface LayerSpec { path: string; name: string; geometry: "polygon" | "polyline"; fields: readonly string[] }

/** The only layers the sync reads, and the only fields it asks for (R1.2, R2.1, R2.2). */
export const LAYERS: Record<LayerKey, LayerSpec> = {
  plots: {
    path: "ONLINEGISMAP/MapServer/6", name: "LPS Village", geometry: "polygon",
    fields: ["objectid", "plot_code", "plot_code_", "plot_no", "plot_categ", "symbology", "alloted_ex", "polylength", "polywidth",
      "lpsvillage", "township", "sector", "colony", "block", "regcode_n", "regcode_e", "regcode_s", "regcode_w"],
  },
  roads: { path: "ONLINEGISMAP/MapServer/1", name: "ROADS_R1", geometry: "polyline", fields: ["objectid", "department"] },
  burial: { path: "ONLINEGISMAP/MapServer/2", name: "BURIALGROUNDS_R1", geometry: "polygon", fields: ["objectid", "village", "descr"] },
  water: { path: "ONLINEGISMAP/MapServer/3", name: "WATERBODY_R1", geometry: "polygon", fields: ["objectid", "village", "remarks"] },
  allotted: { path: "BBAS_GISMAP/MapServer/0", name: "Allocated Lands", geometry: "polygon", fields: ["objectid", "label", "type"] },
};
const LAYER_ORDER: LayerKey[] = ["plots", "roads", "burial", "water", "allotted"];
const MAX_PAGE = 2000;
const RETRIES = 3;
const MIN_OF_REPORTED = 0.99; // R1.7
const MIN_OF_CURRENT = 0.9; // R1.7, skipped with --force
// Rows per insert. Each batch is one JSON parameter, so this sets the number of round trips: about 20 for the whole
// copy. That matters when the API is in Washington and the database in Mumbai (spec 2026-12-22-admin-system-page, T5).
const BATCH = 5000;

/** Why a run failed, recorded in lps_sync.error_kind (spec 2026-12-22-admin-system-page, D4). */
export type SyncErrorKind = "unreachable" | "layers" | "incomplete" | "smaller" | "stopped" | "other";

/** A problem worth a plain message (no stack trace) when run from the command line. */
export class SyncError extends Error {
  constructor(message: string, readonly kind: SyncErrorKind = "other") { super(message); }
}

/** Another run is going (spec 2026-12-22-admin-system-page, R2.3). */
export class SyncBusy extends SyncError {
  constructor(readonly startedAt: Date) { super(`An update has been running since ${clockTime(startedAt)}.`); }
}

/** "10:12 am", in India's time zone: the site's admins are there. */
export const clockTime = (d: Date) => d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

/** A run still unfinished this long after it started has stopped: the function running it is long gone (R2.5). */
export const STALE_MINUTES = 10;
const RUN_LOCK = 7262172002; // the migration runner's advisory lock key plus one

export interface RunStarter {
  source: string;
  startedFrom: "command" | "admin";
  /** The admin who started it. */
  startedBy?: number;
}

/**
 * Records the start of a run, or refuses with SyncBusy while another is going, however it was started (R2.3).
 * Runs left unfinished for STALE_MINUTES are first marked stopped (R2.5). The run row is the lock (D3): a
 * transaction-level advisory lock makes the check and the insert one step, and works through Neon's pooler.
 */
export async function startRun(db: Db, who: RunStarter): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock($1)", [RUN_LOCK]);
    await tx.query(
      `UPDATE lps_sync SET finished_at = now(), error = 'Stopped before it finished.', error_kind = 'stopped'
       WHERE finished_at IS NULL AND started_at < now() - make_interval(mins => $1::int)`, [STALE_MINUTES]);
    const running = (await tx.query<{ started_at: Date }>("SELECT started_at FROM lps_sync WHERE finished_at IS NULL ORDER BY id DESC LIMIT 1")).rows[0];
    if (running) throw new SyncBusy(new Date(running.started_at));
    return (await tx.query<{ id: number }>(
      "INSERT INTO lps_sync (source, started_from, started_by) VALUES ($1, $2, $3) RETURNING id",
      [who.source, who.startedFrom, who.startedBy ?? null])).rows[0].id;
  });
}

/** Refuses a service root that is not APCRDA's own host (R2.2). */
export function checkRoot(root: string, allowedHosts = ALLOWED_HOSTS): string {
  const clean = root.replace(/\/+$/, "");
  let url: URL;
  try { url = new URL(clean); } catch { throw new SyncError(`Not a valid service root: ${root}`); }
  if (!allowedHosts.includes(url.hostname)) {
    throw new SyncError(`Refusing to read from ${url.hostname}: the sync only reads APCRDA's layers on ${ALLOWED_HOSTS.join(", ")}.`);
  }
  return clean;
}

export interface SyncOptions {
  root?: string;
  dryRun?: boolean;
  force?: boolean;
  /** Pause between requests to APCRDA. */
  delayMs?: number;
  /** First retry wait; later ones double. */
  retryBaseMs?: number;
  /** Hosts the root may point at. Only tests change this. */
  allowedHosts?: string[];
  /** A run already recorded by startRun() (the System page). Without one, the sync starts its own, as the command line. */
  runId?: number;
  log?: (line: string) => void;
}

export interface SyncReport {
  dryRun: boolean;
  version: number | null;
  counts: CopyCounts;
  reported: Record<LayerKey, number>;
  legend: LegendEntry[];
  requests: number;
  ms: number;
}

// ---------- APCRDA responses ----------
const s = z.string().nullable().optional();
const n = z.number().nullable().optional();
const color = z.array(z.number()).nullable().optional();
const layerMeta = z.object({
  name: z.string(),
  geometryType: z.string().nullable().optional(),
  maxRecordCount: z.number().optional(),
  fields: z.array(z.object({ name: z.string() })).nullable().optional(),
  advancedQueryCapabilities: z.object({ supportsPagination: z.boolean().optional() }).nullable().optional(),
  drawingInfo: z.object({
    renderer: z.object({
      type: z.string(),
      field1: s,
      uniqueValueInfos: z.array(z.object({
        value: z.union([z.string(), z.number()]),
        label: s,
        symbol: z.object({ color, style: s, outline: z.object({ color, width: n }).nullable().optional() }).nullable().optional(),
      })).nullable().optional(),
    }).nullable().optional(),
  }).nullable().optional(),
});
const serviceMeta = z.object({ layers: z.array(z.object({ id: z.number(), name: z.string() })).optional() });
const countResponse = z.object({ count: z.number() });
const rings = z.array(z.array(z.array(z.number()).min(2)));
const geometry = z.object({ rings: rings.optional(), paths: rings.optional() }).nullable().optional();
const page = z.object({
  features: z.array(z.object({ attributes: z.record(z.string(), z.unknown()), geometry })),
  exceededTransferLimit: z.boolean().optional(),
});
// zod drops any attribute not named here (R2.3).
const plotAttrs = z.object({
  objectid: z.number(), plot_code: s, plot_code_: s, plot_no: n, plot_categ: s, symbology: s, alloted_ex: n, polylength: n, polywidth: n,
  lpsvillage: s, township: n, sector: n, colony: n, block: n, regcode_n: s, regcode_e: s, regcode_s: s, regcode_w: s,
});
const featureAttrs = z.object({ objectid: z.number(), department: s, village: s, descr: s, remarks: s, label: s, type: s });

/** A plot code: letters and digits in dash-separated parts, like 13-535-2974-11-C18. APCRDA sometimes puts a description such as "Residential Vacant" there instead. */
const CODE_SHAPE = /^[0-9A-Z]+(-[0-9A-Z]+)+$/;

/** APCRDA uses " " for empty text. */
const text = (v: string | null | undefined) => (typeof v === "string" && v.trim() ? v.trim() : null);
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const fmt = (x: number) => x.toLocaleString("en-IN");

// ---------- geometry ----------
type LatLng = [number, number];

/** [lng, lat] rings from the service to our [lat, lng]. */
const flip = (r: number[][][]) => r.map((ring) => ring.map((pt) => [pt[1], pt[0]] as LatLng));

function bboxOf(parts: LatLng[][]) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const part of parts) for (const [lat, lng] of part) {
    const m = toMerc(lat, lng);
    minx = Math.min(minx, m.x); maxx = Math.max(maxx, m.x); miny = Math.min(miny, m.y); maxy = Math.max(maxy, m.y);
  }
  return { minx, miny, maxx, maxy };
}

// ---------- the sync ----------

export async function syncLps(db: Db, opts: SyncOptions = {}): Promise<SyncReport> {
  const started = Date.now();
  const root = checkRoot(opts.root ?? DEFAULT_ROOT, opts.allowedHosts);
  const log = opts.log ?? (() => {});
  const delayMs = opts.delayMs ?? 1000;
  const retryBaseMs = opts.retryBaseMs ?? 2000;
  const dryRun = !!opts.dryRun;

  let requests = 0, lastRequestAt = 0;
  async function getJson(path: string, params: Record<string, string>): Promise<unknown> {
    const url = new URL(`${root}/${path}`);
    url.search = new URLSearchParams({ ...params, f: "json" }).toString();
    let last: unknown;
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
      if (attempt) await sleep(retryBaseMs * 2 ** (attempt - 1));
      const wait = lastRequestAt + delayMs - Date.now();
      if (wait > 0) await sleep(wait);
      lastRequestAt = Date.now();
      requests++;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { accept: "application/json" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json() as { error?: { code?: number; message?: string } };
        if (body && typeof body === "object" && body.error) {
          const err = new Error(`APCRDA answered with an error: ${body.error.code ?? ""} ${body.error.message ?? ""}`.trim());
          if (body.error.code === 400) throw Object.assign(err, { final: true }); // a bad request will not get better
          throw err;
        }
        return body;
      } catch (e) {
        last = e;
        if ((e as { final?: boolean }).final) break;
      }
    }
    throw new SyncError(`Could not read ${path} from APCRDA: ${(last as Error)?.message ?? last}\nNothing was changed. If APCRDA's GIS site is down, try again later.`, "unreachable");
  }

  const runId: number | null = dryRun ? null : opts.runId ?? await startRun(db, { source: root, startedFrom: "command" });

  try {
    // 1. Check every layer before downloading anything (R1.4).
    const problems: string[] = [];
    const metas = {} as Record<LayerKey, z.infer<typeof layerMeta>>;
    for (const key of LAYER_ORDER) {
      const spec = LAYERS[key];
      const parsed = layerMeta.safeParse(await getJson(spec.path, {}));
      if (!parsed.success) { problems.push(`${key}: ${spec.path} did not describe a layer`); continue; }
      const meta = (metas[key] = parsed.data);
      if (meta.name !== spec.name) problems.push(`${key}: expected the layer "${spec.name}" at ${spec.path}, found "${meta.name}"`);
      const have = new Set((meta.fields ?? []).map((f) => f.name));
      const missing = spec.fields.filter((f) => !have.has(f));
      if (missing.length) problems.push(`${key}: ${spec.path} is missing the field(s) ${missing.join(", ")}`);
      if (meta.advancedQueryCapabilities?.supportsPagination === false) problems.push(`${key}: ${spec.path} does not support paging`);
      const geometryType = spec.geometry === "polygon" ? "esriGeometryPolygon" : "esriGeometryPolyline";
      if (meta.geometryType && meta.geometryType !== geometryType) problems.push(`${key}: ${spec.path} holds ${meta.geometryType}, expected ${geometryType}`);
    }
    const renderer = metas.plots?.drawingInfo?.renderer;
    if (metas.plots && (renderer?.type !== "uniqueValue" || renderer.field1 !== "symbology")) {
      problems.push(`plots: the legend is not keyed on "symbology" (renderer ${renderer?.type ?? "missing"} on ${renderer?.field1 ?? "nothing"})`);
    }
    if (problems.length) {
      const services = [...new Set(LAYER_ORDER.map((k) => LAYERS[k].path.replace(/\/\d+$/, "")))];
      const listing: string[] = [];
      for (const svc of services) {
        try {
          const layers = serviceMeta.parse(await getJson(svc, {})).layers ?? [];
          listing.push(`  ${svc}: ${layers.map((l) => `${l.id} ${l.name}`).join(" | ") || "(no layers)"}`);
        } catch { listing.push(`  ${svc}: could not be read`); }
      }
      throw new SyncError(`APCRDA's layers are not as expected, so nothing was changed:\n  ${problems.join("\n  ")}\nWhat the services have now:\n${listing.join("\n")}`, "layers");
    }
    const legend: LegendEntry[] = (renderer!.uniqueValueInfos ?? []).map((u) => ({
      value: String(u.value), label: text(u.label) ?? String(u.value),
      fill: u.symbol?.color ?? null, fillStyle: u.symbol?.style ?? null, outline: u.symbol?.outline?.color ?? null, outlineWidth: u.symbol?.outline?.width ?? null,
    }));
    log(`Layers OK: ${LAYER_ORDER.map((k) => `${k}(${LAYERS[k].path.replace("/MapServer", "")})`).join(" ")}`);
    log(`Legend: ${legend.length} zones`);

    // 2. Counts.
    const reported = {} as Record<LayerKey, number>;
    for (const key of LAYER_ORDER) {
      reported[key] = countResponse.parse(await getJson(`${LAYERS[key].path}/query`, { where: "1=1", returnCountOnly: "true" })).count;
    }

    // 3. Download everything into memory. Nothing is written until it is all here and checked (D11).

    async function* pages(key: LayerKey) {
      // An empty layer has nothing to fetch, and APCRDA's server answers a data query on one with an error (R1.8).
      if (reported[key] === 0) return;
      const spec = LAYERS[key];
      const size = Math.min(metas[key].maxRecordCount ?? MAX_PAGE, MAX_PAGE);
      const maxPages = Math.ceil(reported[key] / size) + 5;
      for (let i = 0, offset = 0; i < maxPages; i++) {
        const p = page.parse(await getJson(`${spec.path}/query`, {
          where: "1=1", outFields: spec.fields.join(","), returnGeometry: "true", outSR: "4326", geometryPrecision: "7",
          orderByFields: "objectid ASC", resultOffset: String(offset), resultRecordCount: String(size),
        }));
        if (!p.features.length) return;
        yield p.features;
        offset += p.features.length;
        if (!p.exceededTransferLimit && p.features.length < size) return;
      }
    }

    // Plots
    const seen = new Set<string>(), seenIds = new Set<number>();
    const plotRows: Record<string, unknown>[] = [];
    let downloaded = 0, uncoded = 0, duplicates = 0, noOutline = 0, maxHalfSize = 0;
    let ext: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    for await (const feats of pages("plots")) {
      downloaded += feats.length;
      for (const f of feats) {
        const a = plotAttrs.parse(f.attributes);
        if (seenIds.has(a.objectid)) continue; // the same record on two pages
        seenIds.add(a.objectid);
        const r = f.geometry?.rings;
        if (!r?.length || r[0].length < 3) { noOutline++; continue; }
        // Every parcel is drawn. Only the first record of a code can be looked up by it (R1.9).
        let code = text(a.plot_code)?.toUpperCase() ?? null;
        if (code && !CODE_SHAPE.test(code)) code = null;
        if (!code) uncoded++;
        else if (seen.has(code)) { duplicates++; code = null; }
        else seen.add(code);
        const ll = flip(r);
        const outline = ll[0].length > 3 ? ll[0].slice(0, -1) : ll[0]; // the last point repeats the first
        const lat = outline.reduce((t, p) => t + p[0], 0) / outline.length, lng = outline.reduce((t, p) => t + p[1], 0) / outline.length;
        const c = toMerc(lat, lng);
        let half = 0, minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
        for (const ring of ll) for (const [la, ln] of ring) {
          const m = toMerc(la, ln);
          half = Math.max(half, Math.abs(m.x - c.x), Math.abs(m.y - c.y));
          minx = Math.min(minx, m.x); maxx = Math.max(maxx, m.x); miny = Math.min(miny, m.y); maxy = Math.max(maxy, m.y);
        }
        maxHalfSize = Math.max(maxHalfSize, half);
        ext = [Math.min(ext[0], minx), Math.min(ext[1], miny), Math.max(ext[2], maxx), Math.max(ext[3], maxy)];
        const zone = text(a.symbology);
        plotRows.push({
          objectid: a.objectid, code, code_old: text(a.plot_code_), plot_no: a.plot_no ?? null, category: text(a.plot_categ), zone, village: text(a.lpsvillage),
          township: a.township ?? null, sector: a.sector ?? null, colony: a.colony ?? null, block: a.block ?? null,
          allotted_sq_yd: a.alloted_ex ?? null, length_ft: a.polylength ?? null, width_ft: a.polywidth ?? null,
          nbr_n: text(a.regcode_n), nbr_e: text(a.regcode_e), nbr_s: text(a.regcode_s), nbr_w: text(a.regcode_w),
          rings: ll, lat, lng, cx: c.x, cy: c.y, half, minx, miny, maxx, maxy,
        });
      }
      log(`  plots ${fmt(downloaded)} of ${fmt(reported.plots)}`);
    }
    const stored = plotRows.length;

    // Other layers
    const featureRows: Record<string, unknown>[] = [];
    const featureCounts = { roads: 0, burial: 0, water: 0, allotted: 0 };
    const featureDownloaded = { roads: 0, burial: 0, water: 0, allotted: 0 };
    for (const key of ["roads", "burial", "water", "allotted"] as const) {
      for await (const feats of pages(key)) {
        featureDownloaded[key] += feats.length;
        for (const f of feats) {
          const a = featureAttrs.parse(f.attributes);
          const parts = LAYERS[key].geometry === "polyline" ? f.geometry?.paths : f.geometry?.rings;
          if (!parts?.length) continue;
          const ll = flip(parts);
          const [name, kind] = key === "roads" ? [text(a.department), null]
            : key === "burial" ? [text(a.descr), text(a.village)]
              : key === "water" ? [text(a.remarks), text(a.village)]
                : [text(a.label), text(a.type)];
          featureRows.push({ layer: key, name, kind, geom: LAYERS[key].geometry === "polyline" ? { paths: ll } : { rings: ll }, ...bboxOf(ll) });
          featureCounts[key]++;
        }
      }
    }

    // 4. Is it complete? (R1.7, R1.8)
    const counts: CopyCounts = {
      plots: stored, codes: seen.size, uncoded, ...featureCounts, duplicates, noOutline,
      extent: stored ? ext : null, maxHalfSize: Math.ceil(maxHalfSize),
    };
    const short: string[] = [];
    const got: Record<LayerKey, number> = { plots: downloaded, ...featureDownloaded };
    for (const key of LAYER_ORDER) {
      if (got[key] < reported[key] * MIN_OF_REPORTED) short.push(`${key}: only ${fmt(got[key])} of the ${fmt(reported[key])} APCRDA reports were downloaded`);
    }
    if (!seen.size) short.push("plots: no plots with a code were downloaded");
    const current = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM lps_plots")).rows[0].n;
    const otherProblems = short.length;
    if (!opts.force && current > 0 && stored < current * MIN_OF_CURRENT) {
      short.push(`plots: the new copy has ${fmt(stored)} plots, much fewer than the ${fmt(current)} in the current copy (use --force if that is expected)`);
    }
    // "smaller" only when the size check is the one problem, so it can later be accepted on purpose (R2.8).
    if (short.length) throw new SyncError(`The download is incomplete, so nothing was changed:\n  ${short.join("\n  ")}`, otherProblems ? "incomplete" : "smaller");

    for (const key of LAYER_ORDER) {
      const extra = key === "plots"
        ? `   (${fmt(seen.size)} with a code; drawn only: ${fmt(uncoded)} without a code, ${fmt(duplicates)} repeated code${duplicates === 1 ? "" : "s"}${noOutline ? `; ${fmt(noOutline)} without an outline skipped` : ""})`
        : "";
      log(`${key.padEnd(9)} ${fmt(got[key]).padStart(7)} of ${fmt(reported[key])}${extra}`);
    }

    if (dryRun) {
      log(`Dry run: everything checked, nothing changed. ${requests} requests.`);
      return { dryRun, version: null, counts, reported, legend, requests, ms: Date.now() - started };
    }

    // 5. Write the new copy in one transaction (R1.6, D11): readers see the whole old copy or the whole new one,
    // and a failure part-way rolls everything back. TRUNCATE (transactional in Postgres) frees the old copy's
    // space at once, where DELETE would leave ~75 MB of dead rows after every sync. It also locks the copy
    // tables until the commit, so lookups, pictures and tiles wait for the write.
    const writeStarted = Date.now();
    await db.transaction(async (tx) => {
      await tx.exec("TRUNCATE lps_plots, lps_features, lps_pictures RESTART IDENTITY");
      for (let i = 0; i < plotRows.length; i += BATCH) await insertPlots(tx, plotRows.slice(i, i + BATCH));
      for (let i = 0; i < featureRows.length; i += BATCH) await insertFeatures(tx, featureRows.slice(i, i + BATCH));
      await tx.query("UPDATE lps_sync SET counts = $1::jsonb, legend = $2::jsonb, ok = true, finished_at = now() WHERE id = $3",
        [JSON.stringify(counts), JSON.stringify(legend), runId]);
    });
    log(`Copy replaced in ${((Date.now() - writeStarted) / 1000).toFixed(1)} s. Version ${runId}. Pictures cleared. ${requests} requests in ${((Date.now() - started) / 1000).toFixed(0)} s.`);
    return { dryRun, version: runId, counts, reported, legend, requests, ms: Date.now() - started };
  } catch (e) {
    if (runId != null) {
      try {
        await db.query("UPDATE lps_sync SET finished_at = now(), error = $1, error_kind = $2 WHERE id = $3",
          [String((e as Error)?.message ?? e).slice(0, 4000), e instanceof SyncError ? e.kind : "other", runId]);
      }
      catch { /* keep the original error */ }
    }
    throw e;
  }
}

async function insertPlots(tx: Tx, rows: Record<string, unknown>[]) {
  await tx.query(
    `INSERT INTO lps_plots (objectid, code, code_old, plot_no, category, zone, village, township, sector, colony, block, allotted_sq_yd, length_ft, width_ft,
       nbr_n, nbr_e, nbr_s, nbr_w, rings, lat, lng, cx, cy, half, minx, miny, maxx, maxy)
     SELECT objectid, code, code_old, plot_no, category, zone, village, township, sector, colony, block, allotted_sq_yd, length_ft, width_ft,
       nbr_n, nbr_e, nbr_s, nbr_w, rings, lat, lng, cx, cy, half, minx, miny, maxx, maxy
     FROM jsonb_to_recordset($1::jsonb) AS x(objectid int, code text, code_old text, plot_no int, category text, zone text, village text, township int, sector int,
       colony int, block int, allotted_sq_yd float8, length_ft float8, width_ft float8, nbr_n text, nbr_e text, nbr_s text, nbr_w text,
       rings jsonb, lat float8, lng float8, cx float8, cy float8, half float8, minx float8, miny float8, maxx float8, maxy float8)`,
    [JSON.stringify(rows)]);
}

async function insertFeatures(tx: Tx, rows: Record<string, unknown>[]) {
  await tx.query(
    `INSERT INTO lps_features (layer, name, kind, geom, minx, miny, maxx, maxy)
     SELECT layer, name, kind, geom, minx, miny, maxx, maxy
     FROM jsonb_to_recordset($1::jsonb) AS x(layer text, name text, kind text, geom jsonb, minx float8, miny float8, maxx float8, maxy float8)`,
    [JSON.stringify(rows)]);
}

// ---------- command line ----------

async function main() {
  await import("dotenv/config");
  const args = process.argv.slice(2);
  const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const dryRun = args.includes("--dry-run"), force = args.includes("--force");
  const delayMs = Number(opt("delay") ?? 1000);
  if (!Number.isFinite(delayMs) || delayMs < 0) throw new SyncError("--delay must be a number of milliseconds");
  if (process.env.APCRDA_BASE) console.warn("APCRDA_BASE is no longer used. The sync reads the layers fixed in spec 2026-12-15-apcrda-local-copy under APCRDA_GIS_ROOT.");

  const url = process.env.DATABASE_URL || undefined;
  const root = process.env.APCRDA_GIS_ROOT || DEFAULT_ROOT;
  console.log(`Source: ${root}   Database: ${url ? "DATABASE_URL" : "local embedded"}${dryRun ? "   (dry run)" : ""}`);

  const { openDb } = await import("./db.js");
  const db = await openDb(url, url ? undefined : process.env.PGLITE_DIR || "./.data/pglite");
  try {
    // The local database is brought up to date; a real one must already be, by a deploy (spec 2026-12-17-schema-migrations, R3.5).
    if (url) await requireMigrated(db); else await migrate(db, { embedded: true });
    await syncLps(db, { root, dryRun, force, delayMs, log: (l) => console.log(l) });
  }
  finally { await db.close(); }
}

if (process.argv[1]?.endsWith("lpsSync.ts")) {
  main().catch((e) => {
    console.error(e instanceof SyncError || e instanceof MigrationError ? `\n${e.message}` : e);
    process.exit(1);
  });
}
