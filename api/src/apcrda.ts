import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { Db } from "./db.js";
import type { Config } from "./config.js";
import { HttpError } from "./http.js";

/**
 * Look up an LPS plot by code in APCRDA's public GIS map service.
 *
 * Only these fields are ever requested. The layer also holds the farmer's name (farmer_n) and
 * registration codes; they are deliberately NOT requested, stored or returned.
 */
const OUT_FIELDS = [
  "plot_code", "plot_no", "plot_categ", "alloted_ex", "polylength", "polywidth", "village", "lpsvillage",
  "sector", "colony", "block", "township", "regcode_n", "regcode_e", "regcode_s", "regcode_w",
].join(",");

const CACHE_HOURS = 24;
const TIMEOUT_MS = 8000;

/** Plot codes look like 13-535-2974-11-C18. Letters, digits and dashes only. */
export function normalizeCode(raw: string): string {
  const code = raw.trim().toUpperCase();
  if (!/^[0-9A-Z-]{6,30}$/.test(code)) throw new HttpError(400, "Enter a plot code like 13-535-2974-11-C18");
  return code;
}

const feature = z.object({
  attributes: z.object({
    plot_code: z.string(),
    plot_no: z.number().nullable().optional(),
    plot_categ: z.string().nullable().optional(),
    alloted_ex: z.number().nullable().optional(),
    polylength: z.number().nullable().optional(),
    polywidth: z.number().nullable().optional(),
    village: z.string().nullable().optional(),
    lpsvillage: z.string().nullable().optional(),
    sector: z.number().nullable().optional(),
    colony: z.number().nullable().optional(),
    block: z.number().nullable().optional(),
    township: z.number().nullable().optional(),
    regcode_n: z.string().nullable().optional(),
    regcode_e: z.string().nullable().optional(),
    regcode_s: z.string().nullable().optional(),
    regcode_w: z.string().nullable().optional(),
  }),
  geometry: z.object({ rings: z.array(z.array(z.tuple([z.number(), z.number()]).rest(z.number()))) }).nullable().optional(),
});
const response = z.object({ features: z.array(feature).optional(), error: z.unknown().optional() });

export interface ApcrdaPlot {
  plotCode: string;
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
  boundary: [number, number][]; // [lat, lng]
  center: { lat: number; lng: number } | null;
  mapsLink: string | null;
  source: "APCRDA GIS";
}

export async function fetchPlot(base: string, code: string): Promise<ApcrdaPlot> {
  const url = new URL(base.replace(/\/$/, "") + "/query");
  // The code is validated to [0-9A-Z-] so it cannot break out of the quoted SQL string.
  url.search = new URLSearchParams({
    where: `plot_code='${code}'`, outFields: OUT_FIELDS, returnGeometry: "true", outSR: "4326", resultRecordCount: "1", f: "json",
  }).toString();

  let json: unknown;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "application/json" } });
    if (!res.ok) throw new HttpError(502, "APCRDA's map service returned an error. Try again later.");
    json = await res.json();
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(504, "APCRDA's map service did not respond. Try again later.");
  }

  const parsed = response.safeParse(json);
  if (!parsed.success || parsed.data.error) throw new HttpError(502, "APCRDA's map service returned an unexpected answer.");
  const f = parsed.data.features?.[0];
  if (!f) throw new HttpError(404, "No plot found with that code in APCRDA records");

  const a = f.attributes;
  const ring = f.geometry?.rings?.[0] ?? [];
  const boundary = ring.map((p) => [p[1], p[0]] as [number, number]); // service gives [lng, lat]
  const pts = boundary.length > 1 ? boundary.slice(0, -1) : boundary; // last point repeats the first
  const center = pts.length
    ? { lat: pts.reduce((s, p) => s + p[0], 0) / pts.length, lng: pts.reduce((s, p) => s + p[1], 0) / pts.length }
    : null;
  return {
    plotCode: a.plot_code,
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
    neighbours: { north: a.regcode_n ?? null, east: a.regcode_e ?? null, south: a.regcode_s ?? null, west: a.regcode_w ?? null },
    boundary,
    center,
    mapsLink: center ? `https://www.google.com/maps?q=${center.lat.toFixed(6)},${center.lng.toFixed(6)}` : null,
    source: "APCRDA GIS",
  };
}

export function apcrdaRouter(db: Db, cfg: Config) {
  const r = Router();
  const limiter = cfg.rateLimit
    ? rateLimit({ windowMs: 60 * 60 * 1000, limit: 40, standardHeaders: true, legacyHeaders: false })
    : (_q: unknown, _s: unknown, n: () => void) => n();

  // The map service URL is public; the browser uses it to draw the LPS plot layer.
  const layer = /^(.*)\/(\d+)\/?$/.exec(cfg.apcrdaBase);
  r.get("/status", (_req, res) => res.json({
    enabled: cfg.apcrdaLookup,
    ...(layer && { mapService: layer[1], layerId: Number(layer[2]) }),
  }));

  r.get("/:code", limiter, async (req, res) => {
    if (!cfg.apcrdaLookup) throw new HttpError(503, "APCRDA plot lookup is not enabled");
    const code = normalizeCode(String(req.params.code));

    const hit = (await db.query(
      `SELECT data, fetched_at FROM apcrda_cache WHERE code = $1 AND fetched_at > now() - interval '${CACHE_HOURS} hours'`, [code])).rows[0];
    if (hit) return void res.json({ plot: hit.data, fetchedAt: hit.fetched_at, cached: true });

    const plot = await fetchPlot(cfg.apcrdaBase, code);
    await db.query(
      `INSERT INTO apcrda_cache (code, data, fetched_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (code) DO UPDATE SET data = EXCLUDED.data, fetched_at = now()`, [code, JSON.stringify(plot)]);
    res.json({ plot, fetchedAt: new Date().toISOString(), cached: false });
  });

  return r;
}
