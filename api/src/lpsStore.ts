import type { Db } from "./db.js";

/**
 * PropSara's own copy of APCRDA's LPS layers (spec 2026-12-15-apcrda-local-copy): projection helpers and the legend.
 * Filled by `npm run lps:sync`, read by the API. The tables are created by api/migrations/20261217-0001-lps-copy.sql.
 */

/** Parcels larger than this (Mercator metres from centre to corner) are found by bounding box instead of by centre. */
export const BIG_HALF_SIZE = 100;

/** One entry of the LPS app's plot legend, as APCRDA publishes it. Colours are RGBA, 0-255. */
export interface LegendEntry {
  value: string;
  label: string;
  fill: number[] | null;
  /** The ArcGIS fill pattern, such as `esriSFSSolid` or `esriSFSBackwardDiagonal` (D10). Missing in copies made before D10: solid. */
  fillStyle?: string | null;
  outline: number[] | null;
  outlineWidth: number | null;
}

export interface CopyCounts {
  /** Every parcel stored, all drawn. */
  plots: number;
  /** Parcels that can be looked up by code. */
  codes: number;
  /** Parcels with no code from APCRDA (drawn only). */
  uncoded: number;
  roads: number;
  burial: number;
  water: number;
  allotted: number;
  /** Repeats of a code already seen (drawn only; the first record keeps the code). */
  duplicates: number;
  /** Records with no usable outline (not stored). */
  noOutline: number;
  /** Web Mercator bounds of every plot vertex: [minx, miny, maxx, maxy]. */
  extent: [number, number, number, number] | null;
  /** The largest distance from a plot's centre to one of its corners, in Mercator metres. */
  maxHalfSize: number;
}

export interface Copy {
  id: number;
  finishedAt: string;
  counts: CopyCounts;
  legend: LegendEntry[];
}

/** The copy in force: the newest successful sync, or null when there has never been one. */
export async function currentCopy(db: Db): Promise<Copy | null> {
  const row = (await db.query(
    "SELECT id, finished_at, counts, legend FROM lps_sync WHERE ok ORDER BY id DESC LIMIT 1")).rows[0];
  return row ? { id: row.id, finishedAt: new Date(row.finished_at).toISOString(), counts: row.counts, legend: row.legend } : null;
}

// ---------- Web Mercator (EPSG:3857), the projection used for map frames and tiles ----------
const R = 6378137;
export const toMerc = (lat: number, lng: number) => ({
  x: (lng * Math.PI * R) / 180,
  y: Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * R,
});
export const fromMerc = (x: number, y: number) => ({
  lat: (Math.atan(Math.exp(y / R)) * 360) / Math.PI - 90,
  lng: (x * 180) / (Math.PI * R),
});
