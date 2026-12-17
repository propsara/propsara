-- lps-copy
-- Tables for PropSara's own copy of APCRDA's LPS layers, filled by npm run lps:sync (spec 2026-12-15-apcrda-local-copy).
-- Moved from LPS_SCHEMA in api/src/lpsStore.ts (spec 2026-12-17-schema-migrations, R4.3). IF NOT EXISTS because
-- local databases already have them.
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
