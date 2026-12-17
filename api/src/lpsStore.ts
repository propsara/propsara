import type { Db } from "./db.js";

/**
 * PropSara's own copy of APCRDA's LPS layers (spec 2026-12-15-apcrda-local-copy). Filled by `npm run lps:sync`, read by the API.
 *
 * Kept separate from the main schema so the sync command can create these tables in a database whose
 * deployed code is still an older version, without touching anything that version uses (R1.13).
 */
export const LPS_SCHEMA = `
CREATE TABLE IF NOT EXISTS lps_plots (
  objectid INT PRIMARY KEY,
  -- Null for parcels APCRDA gives no code (road reserves, parks, vacant plots...) and for repeats of a code:
  -- those are drawn but cannot be looked up.
  code TEXT,
  code_old TEXT,
  plot_no INT,
  category TEXT,
  zone TEXT,
  village TEXT,
  township INT, sector INT, colony INT, block INT,
  allotted_sq_yd DOUBLE PRECISION,
  length_ft DOUBLE PRECISION,
  width_ft DOUBLE PRECISION,
  nbr_n TEXT, nbr_e TEXT, nbr_s TEXT, nbr_w TEXT,
  rings JSONB NOT NULL,
  lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL,
  cx DOUBLE PRECISION NOT NULL, cy DOUBLE PRECISION NOT NULL,
  -- Largest distance from the centre to a corner, and the bounding box, in Mercator metres.
  half DOUBLE PRECISION NOT NULL,
  minx DOUBLE PRECISION NOT NULL, miny DOUBLE PRECISION NOT NULL, maxx DOUBLE PRECISION NOT NULL, maxy DOUBLE PRECISION NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS lps_plots_code ON lps_plots (code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS lps_plots_cx ON lps_plots (cx);
CREATE INDEX IF NOT EXISTS lps_plots_cy ON lps_plots (cy);
CREATE INDEX IF NOT EXISTS lps_plots_big ON lps_plots (minx) WHERE half > 100;
CREATE TABLE IF NOT EXISTS lps_features (
  id SERIAL PRIMARY KEY,
  layer TEXT NOT NULL,
  name TEXT, kind TEXT,
  geom JSONB NOT NULL,
  minx DOUBLE PRECISION NOT NULL, miny DOUBLE PRECISION NOT NULL,
  maxx DOUBLE PRECISION NOT NULL, maxy DOUBLE PRECISION NOT NULL
);
CREATE TABLE IF NOT EXISTS lps_sync (
  id SERIAL PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  source TEXT NOT NULL,
  ok BOOLEAN NOT NULL DEFAULT false,
  counts JSONB NOT NULL DEFAULT '{}',
  legend JSONB NOT NULL DEFAULT '[]',
  error TEXT
);
CREATE TABLE IF NOT EXISTS lps_pictures (
  key TEXT PRIMARY KEY,
  png BYTEA NOT NULL,
  sync_id INT NOT NULL,
  drawn_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

/** Parcels larger than this (Mercator metres from centre to corner) are found by bounding box instead of by centre. */
export const BIG_HALF_SIZE = 100;

/** The copied tables a sync replaces in one go, in the order they are swapped. */
export const COPY_TABLES = ["lps_plots", "lps_features"] as const;

export async function migrateLps(db: Db): Promise<void> {
  await db.exec(LPS_SCHEMA);
}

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
