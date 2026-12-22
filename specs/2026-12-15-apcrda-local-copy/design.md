# APCRDA local copy: design

**Status:** Approved 15 Dec 2026, in progress
**Requirements:** [requirements.md](requirements.md) · **Tasks:** [tasks.md](tasks.md)

## 1. Overview

```
            npm run lps:sync  (manual, from a machine in India)
APCRDA  ───────────────────────────────────────────▶  lps_* tables (local PGlite, or Neon in Mumbai)
gis.apcrda.org   ~55 paged requests, allow-listed fields          │
                                                                  │  no live calls to APCRDA
                       ┌──────────────────────────────────────────┤  API runs in Mumbai (Vercel bom1)
                       ▼                      ▼                   ▼
             lookups and search      plan-view pictures      map overlay tiles
             /api/apcrda/:code       /api/apcrda/:code/      /api/apcrda/tiles/
             /api/apcrda/search      snapshot (PNG, stored)  {z}/{x}/{y}.png (browser cache only)
```

Pictures and tiles use one renderer. It draws the plots and features inside a map frame as SVG, in the LPS legend's colours, and `@resvg/resvg-js` turns that SVG into a PNG.

## 2. Source: APCRDA's services

`APCRDA_GIS_ROOT` defaults to `https://gis.apcrda.org/server/rest/services/APCRDAGIS`. The layers are fixed in code, and the table shows them as checked on 15 Dec 2026.

| Key | Path under the root | Expected name | Rows | Page size | Fields requested (allow-list) |
| --- | --- | --- | --- | --- | --- |
| `plots` | `ONLINEGISMAP/MapServer/6` | `LPS Village` (was `LPSVILLAGE` until 16 Dec 2026) | 98,480 | 2,000 | `objectid, plot_code, plot_code_, plot_no, plot_categ, symbology, alloted_ex, polylength, polywidth, lpsvillage, township, sector, colony, block, regcode_n, regcode_e, regcode_s, regcode_w` |
| `roads` | `ONLINEGISMAP/MapServer/1` | `ROADS_R1` | 52 | 1,000 | `objectid, department` |
| `burial` | `ONLINEGISMAP/MapServer/2` | `BURIALGROUNDS_R1` | 25 | 1,000 | `objectid, village, descr` |
| `water` | `ONLINEGISMAP/MapServer/3` | `WATERBODY_R1` | 28 | 1,000 | `objectid, village, remarks` |
| `allotted` | `BBAS_GISMAP/MapServer/0` | `Allocated Lands` | 0 | 1,000 | `objectid, label, type` |

**`ONLINEGISMAP` is the LPS app's own service** (D6). Its plot layer is the one the "GIS @ Amaravati" app shows, with 98,480 plots. `BBAS_GISMAP/MapServer/0` is used only because no other service has allotted lands. It is empty today.

**Never requested.** `ONLINEGISMAP/6` also has `aadhar_no`, `farmer_n`, `farmervlg`, `bb_name`, `bb_address`, `bb_mob_num`, `lps2_owner`, `lps2_own_1`, `rs_no`, `reg_doc_no`, `reg_name`, `reg_date`, `regcode`, `plotcoord`, `applicatio`, `allotmenti` and about 120 more fields. The allow-list is the only source of `outFields` (R2.1).

**Field notes:**
- **Old code:** `plot_code_` holds the old-format code, for example `25-612-4239-H1`. The field name is truncated in APCRDA's data.
- **Neighbours:** `regcode_n/e/s/w` hold the neighbouring plot's code (6-part, for example `16-141-612-4239-24-H1`) or a description such as `17.0 mtr Road` or `Residential Vacant`. They hold no registration data.
- **Units:** `polylength` and `polywidth` are in feet, and `alloted_ex` is in square yards. For example, 31.27 ft × 17.27 ft = 540 sq ft = 60 sq yd.

**Legend (D3).** `ONLINEGISMAP/MapServer/6?f=json` → `drawingInfo.renderer` is a `uniqueValue` renderer on `symbology` with 41 entries. Each entry has `value`, `label`, `symbol.color` (fill, RGBA), `symbol.style` (the fill pattern) and `symbol.outline` (colour and width). 40 entries are `esriSFSSolid`; `R1-Village planning zone` is `esriSFSBackwardDiagonal` (D10). Outlines are black, and `U2- Road reserve zone` is white. The sync stores the entries unchanged (R7.5).

**Host check (R2.2).** The sync builds every URL from the root and the paths above. It refuses to start if the root's host is not `gis.apcrda.org` or if a path is not in this table.

## 3. Data model

The `lps_*` tables are defined in `LPS_SCHEMA` (new, in `api/src/lpsStore.ts`). Both `migrate()` and the sync command run it, so a sync can create them in a database whose deployed code is still the old version (R1.13). Dropping the old tables happens only in `migrate()`.

```sql
CREATE TABLE IF NOT EXISTS lps_plots (
  objectid        INT PRIMARY KEY,             -- APCRDA's record id
  code            TEXT,                        -- plot_code, upper case; null when APCRDA gives none or repeats one (D8)
  code_old        TEXT,                        -- plot_code_
  plot_no         INT,
  category        TEXT,                        -- plot_categ, e.g. H1
  zone            TEXT,                        -- symbology, used for colouring only
  village         TEXT,                        -- lpsvillage, e.g. Mandadam
  township INT, sector INT, colony INT, block INT,
  allotted_sq_yd  DOUBLE PRECISION,
  length_ft       DOUBLE PRECISION,
  width_ft        DOUBLE PRECISION,
  nbr_n TEXT, nbr_e TEXT, nbr_s TEXT, nbr_w TEXT,
  rings           JSONB NOT NULL,              -- [[[lat, lng], ...], ...]; first ring is the outline
  lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL,  -- centre
  cx  DOUBLE PRECISION NOT NULL, cy  DOUBLE PRECISION NOT NULL,  -- centre, Web Mercator metres
  half DOUBLE PRECISION NOT NULL,              -- largest centre-to-corner distance, Mercator metres
  minx, miny, maxx, maxy DOUBLE PRECISION NOT NULL  -- bounding box, Mercator metres
);
CREATE UNIQUE INDEX IF NOT EXISTS lps_plots_code ON lps_plots (code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS lps_plots_cx ON lps_plots (cx);
CREATE INDEX IF NOT EXISTS lps_plots_cy ON lps_plots (cy);
CREATE INDEX IF NOT EXISTS lps_plots_big ON lps_plots (minx) WHERE half > 100;  -- the few large parcels

CREATE TABLE IF NOT EXISTS lps_features (
  id    SERIAL PRIMARY KEY,
  layer TEXT NOT NULL,                         -- roads | burial | water | allotted
  name  TEXT, kind TEXT,
  geom  JSONB NOT NULL,                        -- {"rings": [...]} or {"paths": [...]}, [lat, lng]
  minx DOUBLE PRECISION NOT NULL, miny DOUBLE PRECISION NOT NULL,
  maxx DOUBLE PRECISION NOT NULL, maxy DOUBLE PRECISION NOT NULL  -- Web Mercator bounding box
);

CREATE TABLE IF NOT EXISTS lps_sync (
  id          SERIAL PRIMARY KEY,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  source      TEXT NOT NULL,
  ok          BOOLEAN NOT NULL DEFAULT false,
  counts      JSONB NOT NULL DEFAULT '{}',      -- rows per layer; plots, codes, uncoded, duplicates, noOutline; extent; max plot half-size
  legend      JSONB NOT NULL DEFAULT '[]',      -- [{value, label, fill: [r,g,b,a], fillStyle: 'esriSFSSolid' | ..., outline: [r,g,b,a] | null, outlineWidth}]
  error       TEXT
);

CREATE TABLE IF NOT EXISTS lps_pictures (
  key      TEXT PRIMARY KEY,                    -- <code>|<zoom>
  png      BYTEA NOT NULL,
  sync_id  INT NOT NULL,
  drawn_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

`migrate()` also runs `DROP TABLE IF EXISTS apcrda_cache, apcrda_snapshots` (D5).

**The current copy** is the newest `lps_sync` row with `ok = true`. Its `id` is the copy version used in tile URLs, its `finished_at` is the copy date, and its `legend` is the legend in force.

**Finding things in an area.** Ordinary parcels by their centre, `cx BETWEEN minx - 100 AND maxx + 100 AND cy BETWEEN miny - 100 AND maxy + 100`; the few large parcels (half-size over 100 m) by bounding-box overlap (section 6). B-tree indexes are enough for about 100,000 rows, and PostGIS (which PGlite lacks) is not needed.

**Storage.** About 75 MB for plots and 0.1 MB for the other layers, plus about 40–200 KB per stored picture. Neon's free tier allows 0.5 GB.

`lps_blocks` (block outlines) existed during development and is dropped by `migrate()` (D9).

## 4. Sync command (`api/src/lpsSync.ts`)

```
npm run lps:sync [-- --dry-run] [--force] [--delay 1000]
```

Steps:

1. **Guards.**
   - **Source host (R2.2):** see section 2.
2. **Open the database and run `LPS_SCHEMA`.** Insert an `lps_sync` row with `ok = false` (not for a dry run).
3. **Check the services (R1.4).** Fetch each layer's `?f=json`. Compare the layer name and geometry type (polygon, or polyline for roads), check that every allow-listed field exists and that paging is supported, and check that the plots layer's renderer is `uniqueValue` on `symbology`. On a mismatch, fail with the expected and actual values and list each service's current layers (from the service's `?f=json`). Then take the legend from the renderer (R1.3).
4. **Count.** Request `returnCountOnly=true` for each layer.
5. **Download (R1.5).** For each layer, request `where=1=1`, `orderByFields=objectid`, `resultOffset`, `resultRecordCount=<page size>`, `outFields=<allow-list>`, `outSR=4326`, `geometryPrecision=7`. Pause `--delay` between requests. Retry 3 times with 2, 4 and 8 second back-off. Validate each page with zod, which strips anything unexpected.
   - Plot codes are upper-cased. A value that is not shaped like a code (letters and digits in dash-separated parts) counts as no code. Every parcel with an outline is stored; a repeated code keeps the first record, by `objectid`, and the repeats are stored with no code (R1.9, D8). Records without an outline are counted and skipped.
   - Rows are kept in memory until the download is complete and checked (D11). Nothing is written to the copy tables during the download, and a record that appears on two pages is kept once.
6. **Derive.** Compute each parcel's centre in lat/lng and Mercator, its half-size and bounding box, and the overall extent.
7. **Check (R1.7, R1.8).** Plots must be at least 99% of APCRDA's count, and at least 90% of the current copy unless `--force` is given. Other layers may be 0. A layer that reports 0 is not queried for data: APCRDA's server answers a data query on an empty layer with `400 Failed to execute query`.
8. **Write (R1.6, D11).** In one transaction (`db.transaction()`): `TRUNCATE` the copy tables and `lps_pictures`, insert the rows in batches of 500, and mark the `lps_sync` row `ok = true` with counts and legend. If anything fails, the transaction rolls back and the old copy stays. `TRUNCATE` rather than `DELETE`, because `DELETE` leaves the old copy as dead rows (about 75 MB per sync) until Postgres vacuums. `TRUNCATE` locks the copy tables until the commit, so lookups, pictures and tiles wait for the write (measured in T26).
9. **On failure:** record the error in `lps_sync` and exit with a non-zero code. The current copy is untouched.
10. **`--dry-run` (R1.11):** stops after step 7 and prints the report. It writes nothing and records no run.

**Transactions (`db.transaction(fn)`).** The `Db` wrapper gives `fn` a handle whose queries all run on one connection between `BEGIN` and `COMMIT`, and rolls back if `fn` throws. On Postgres it takes one client from the pool and returns it afterwards; on the embedded database it uses PGlite's `transaction()`. Separate `db.query("BEGIN")` and `db.query("COMMIT")` calls are not safe, because a pool may run them on different connections.

Expected output:

```
Source: gis.apcrda.org/.../APCRDAGIS   Database: local embedded
Layers OK: plots(ONLINEGISMAP/6) roads(ONLINEGISMAP/1) burial(ONLINEGISMAP/2) water(ONLINEGISMAP/3) allotted(BBAS_GISMAP/0)
Legend: 41 zones
plots     98,480 of 98,480   (79,179 with a code; drawn only: 19,251 without a code, 49 repeated codes; 1 without an outline skipped)
roads         52 of 52
...
Copy replaced in 4.3 s. Version 3. Pictures cleared.
```

A run makes about 55 requests and takes 1–3 minutes at a 1-second delay.

## 5. Lookups (`api/src/apcrda.ts`)

All `fetch` calls to APCRDA are removed from the request path.

- **`loadPlot(db, code)`** reads one row from `lps_plots` and builds the same `ApcrdaPlot` as today's `fetchPlot`: neighbours, road sides, suggested facing, maps link, snapshot frames. `village` comes from `lpsvillage`, and `codeOld` from `plot_code_`. Nearby context (R3.3) comes from `lps_features` rows whose bounding box is within the radius, measured with the existing `distanceToPolygonM`. It returns `{ plot, fetchedAt: <copy date>, cached: true, stale: false }`, so the response shape is unchanged (R3.1, R3.5).
- **`searchCodes(db, q)`** runs `SELECT code, village FROM lps_plots WHERE code LIKE '%' || $1 || '%' ORDER BY code LIMIT 20`. The input is already limited to `[0-9A-Z-]`, so it cannot contain LIKE wildcards (R3.2).
- **Unknown code** gives `HttpError(404, "No plot found with that code in APCRDA records")` (R3.4).
- **Rate limit (R3.6, R9.4).** `/:code`, `/search` and the first drawing of a picture (a picture not yet stored for the current copy) share a per-visitor limit of 300 an hour. Stored pictures are free. Drawing costs CPU, so it is limited like a lookup.
- **Importer (R3.7).** `importPlots.ts` calls the new `loadPlot`. Its `--delay` default becomes 0, and `--images` draws pictures locally. It refuses to run when the database has no copy, rather than importing plots without map positions.
- **Housekeeping.** The `apcrda_cache` code paths, `fetchPlot`, `fetchBoundary` and `fetchSnapshot` are deleted. The current copy (and the set of zones its plots use) is read once and cached in memory for 60 seconds.

## 6. Renderer (`api/src/lpsRender.ts`)

```ts
renderFrame(db, { bbox /* Web Mercator */, width, height, plotNumbers: boolean, names: boolean, transparent: boolean, legend, credit?: string, pad }): Promise<Buffer /* PNG */>
```

**Level of detail** depends on ground metres per pixel, `mpp = bbox width / pixel width`:

| Used for | Ground width | m/px | Draws |
| --- | --- | --- | --- |
| Close picture | 140–500 m | ≤ 0.6 | plots and plot numbers |
| Medium picture | 1.5 km | 1.9 | plots |
| Wide picture | 6 km | 7.5 | plots filled, no outlines |
| Tiles z16–z19 | 611–76 m | 2.4–0.3 | plots, no numbers |
| Tiles z11–z15 | 19.6–1.2 km | 76–4.8 | plots filled, no outlines |

The rule is: plot outlines when `mpp ≤ 3`; wider frames fill each plot with its zone colour and no outline, so neighbouring plots merge into blocks and streets show as gaps (R4.3, D9). A zone missing from the legend keeps its outline so it stays visible. A legend zone with neither a fill nor an outline is not drawn at any zoom (D12). Plot numbers only when `plotNumbers` is true (close pictures only) and the plot is at least 16 px wide. Allotted-land names only when `names` is true (all pictures) and the land is at least 40 px wide. Tiles pass both as false, so they contain no text at all (R5.2).

**Drawing version.** `RENDER_VERSION` in `lpsRender.ts` is bumped whenever the drawing changes. It is part of tile URLs (`?v=<copy>.<drawing>`) and of stored-picture keys, so browsers (which keep tiles for a week) and stored pictures pick up a new drawing without waiting for the next sync. The first browser check showed why: tiles cached under `?v=<copy>` kept the old block outlines after the fix.

**Credit (R7.4).** Pictures carry a small line in the bottom-right corner: "Drawn by PropSara from APCRDA LPS records, copy of <date>". Tiles do not; the map's attribution credits APCRDA instead.

**Colours (D3, R7.5).** Each plot or block takes the fill and outline of its zone's legend entry, as copied:
- **Matching:** an exact match on `value`, else a match ignoring case and spacing (APCRDA's data has `U2-Road Reserve Zone` against the legend's `U2- Road reserve zone`).
- **Fill pattern (D10):** `esriSFSSolid` (or none recorded, for copies made before D10) fills solid. `esriSFSNull` and `esriSFSHollow` do not fill. The hatches (`esriSFSBackwardDiagonal`, `ForwardDiagonal`, `Horizontal`, `Vertical`, `Cross`, `DiagonalCross`) are drawn as an SVG pattern of 1 px lines in the fill colour every 8 px, with nothing between the lines. 8 px divides the 256 px tile, so hatches line up across tiles.
- **No match:** an outline only, `#6b5f4a`.
- **No fill and no outline (D12):** not drawn at any zoom, as in the LPS app, and left out of the map legend. Since 17 Dec 2026 road reserves (`U2- Road reserve zone`) are like this, so streets show as gaps.
- **A fill but no outline:** close frames draw the plot's edge in `#6b5f4a`, so each plot's boundary stays visible. Wide frames draw no outlines anyway.
- **Outline width:** at least 0.5 px, so outlines stay visible at low zoom.

**Other layers:**
- Roads: `#8a8a8a`, wider at closer zoom.
- Water bodies: `#a9d3f0`. Burial grounds: `#b9b1a5`. Allotted lands: `#f6c88f`, with their name.
- These follow the LPS app's general look but are not part of its plot legend.

**Drawing order:** background (`#f7f5ef` for pictures, none for tiles), water, burial grounds, allotted lands, then large parcels, then the other plots (grouped by style), then roads, then labels, then the credit. Roads go over the plots because the plot layer already includes road-reserve plots in white; the road lines mark the main roads on top of them.

**Text.** An OFL-licensed sans-serif TTF (Noto Sans Regular) ships in `api/assets/fonts/` with its licence. It is passed to resvg with `font: { fontFiles: [path], loadSystemFonts: false, defaultFontFamily: "Noto Sans" }`, and its path is resolved from `import.meta.url`.

**Finding what is in a frame.** Ordinary parcels (half-size ≤ 100 m) are found by their centre, with the frame padded by 100 m. Large parcels are found by bounding-box overlap; protected hills reach 2.4 km from their centre, so a single pad would load whole townships for each tile. Large parcels are drawn first and the plots on top, in every frame. Plot number 0 (road reserves and the like) is never printed.

**Coordinates** go from lat/lng to Mercator to pixels: `px = (x − minx) / mpp`, `py = (maxy − y) / mpp`. These are the same frames as `snapshotFrame`, so `polygonPx` matches exactly (R4.1).

## 7. Pictures

**Routes are unchanged (R4.6):**
- `GET /api/apcrda/:code/snapshot?zoom=near|medium|far`
- `GET /api/apcrda/plot/:id/snapshot` (hidden codes, wide view only, R4.4)

**Flow:** look up `lps_pictures[<code>|<zoom>|r<drawing version>]` with the current `sync_id`. A picture from an older copy counts as a miss (this covers a picture drawn while a sync was swapping). On a miss, get the outline from `lps_plots`, compute the frame with `snapshotFrame`, take one unit of the lookup limit, render, store with the current `sync_id`, and return it.

**Storage (R4.5):** a sync clears the table. `pruneApcrda` deletes pictures drawn more than 180 days ago, any left from an older copy, and any drawn by an earlier drawing version.

**Headers (R9.2):** `content-type: image/png` and `cache-control: private, max-age=86400`. Picture URLs carry `&v=<copy>.<drawing version>` (from `status.version`, and in the `snapshots[].path` the lookup returns), so a browser never shows a picture it kept from an older copy or drawing. The server ignores `v`.

**Pre-drawing:** `warmApcrda`, called when a plot is posted or approved, pre-draws the three pictures locally. `refreshApcrda` (Admin action) deletes the plot's pictures and redraws them (R6.5).

## 8. Map tiles

**Route:** `GET /api/apcrda/tiles/:z/:x/:y.png`, registered before `/:code`.

- **Valid input:** `z` from 11 to 19, and integer `x, y` in `[0, 2^z)`. Anything else gets 404.
- **Tile area:** `res = 2·20037508.34 / (256·2^z)`, `minx = −20037508.34 + x·256·res`, `maxy = 20037508.34 − y·256·res`. This is the same as today's `ApcrdaTiles`.
- **Outside the copy's extent:** a shared transparent 256 × 256 PNG, made once (R5.5).
- **Otherwise:** `renderFrame(db, { bbox, width: 256, height: 256, plotNumbers: false, names: false, transparent: true, legend, pad })`.
- **Kept in memory:** tiles at zoom 11–13 cover many plots (the slowest takes about 0.7 s to draw) but there are only 46 of them over the copy, so the server keeps up to 200 in memory, keyed by copy, drawing version and tile. A client that ignores its cache cannot make the server redraw them. Tiles at zoom 14 and up take under 0.1 s and are drawn each time.
- **Headers (R5.4, R9.2):** `Cache-Control: private, max-age=604800, immutable`. The URL carries `?v=<copy version>.<drawing version>`, so a new copy or a new drawing gets new URLs. Tiles are not stored in the database, and shared caches may not store them.
- **Rate limits (R5.6):** tiles skip the general `/api` limiter (`skip` option) and get their own limit of 3,000 per 10 minutes per visitor. `botGuard` still applies.

**Web.** In `MapView.tsx`, `ApcrdaTiles` (APCRDA's export URL) is replaced by `L.tileLayer(apiUrl(status.tiles.url), { minZoom: 11, maxZoom: 19, bounds: status.tiles.bounds, opacity: 0.85, zIndex: 350 })`. `bounds` stops the map asking for tiles outside the copy. The checkbox stays and starts ticked, so the overlay and legend are on when a map opens (R5.1); below zoom 11 it shows "Zoom in to see the plots".
- **Legend (R5.7):** a collapsible "Zones" legend appears under the checkbox when the overlay is on. It lists `status.legend` entries, which are only the zones present in the copy, with their swatches and labels.
- **Attribution (R7.4):** "LPS plots: APCRDA (GIS @ Amaravati), copy of <date>", linking to the LPS app.

## 9. API changes

| Endpoint | Before | After |
| --- | --- | --- |
| `GET /api/apcrda/status` | `{ enabled, mapService, layerId }` | `{ enabled, copiedAt, plots, version, tiles: { url, minZoom, maxZoom, bounds: [[south, west], [north, east]] }, legend: [{ label, fill, outline, hatch }] }` (R6.3). `hatch` is null for a solid fill, or `backward`, `forward`, `horizontal`, `vertical`, `cross` or `diagonal-cross`, so the legend swatch can show the pattern. `version` is `<copy>.<drawing version>`, for picture URLs. Colours are CSS strings such as `rgb(78,198,241)`. With no copy: `{ enabled: false, copiedAt: null, plots: 0, tiles: null, legend: [] }`. |
| `GET /api/apcrda/:code` | live APCRDA, cached 7 days | from the copy; same shape |
| `GET /api/apcrda/search` | live APCRDA | from the copy; same shape |
| `GET /api/apcrda/:code/snapshot` | APCRDA's picture, stored, public cache | our picture, stored, private cache |
| `GET /api/apcrda/plot/:id/snapshot` | same | same, our picture |
| `GET /api/apcrda/tiles/:z/:x/:y.png` | — | new |
| `POST /api/admin/plots/:id/apcrda-refresh` | refetch from APCRDA | redraw pictures |
| `GET /api/admin/stats` | `apcrdaPictures, apcrdaMegabytes` | adds `apcrdaCopy: { copiedAt, plots, lastSync: { ok, finishedAt, error } }` (R6.4) |

**Enabled (R6.1, R6.2)** when `cfg.apcrdaLookup` is true and the current copy has plots. The check is cached in memory for 60 seconds.

## 10. Configuration and hosting

| Item | Change |
| --- | --- |
| `APCRDA_GIS_ROOT` | New. Root of APCRDA's services, used only by the sync. Default: `https://gis.apcrda.org/server/rest/services/APCRDAGIS`. |
| `APCRDA_BASE` | Removed. The API ignores it, and the sync warns if it is set. |
| `APCRDA_LOOKUP` | Now on unless set to `false` (D4). |
| `vercel.json` | API service functions pinned to `bom1` (Mumbai) (R9.1). Check the exact `regions` syntax for the services layout in Vercel's docs when implementing. |
| Neon | Production project in `aws-ap-south-1` (Mumbai) (R9.1). If the current one is elsewhere: create a Mumbai project, `pg_dump` / `pg_restore`, then switch `DATABASE_URL`. |

## 11. Files

**API:**
- New: `lpsStore.ts` (schema and queries), `lpsSync.ts` (command), `lpsRender.ts` (renderer), and the tests `lpsSync.test.ts` and `lpsRender.test.ts`.
- `apcrda.ts`: rewritten as described.
- `db.ts`: runs `LPS_SCHEMA` and drops the old tables.
- `config.ts`: the new settings.
- `app.ts`: tile limiter, and the general limiter skips tiles.
- `leads.ts`: stats and refresh.
- `importPlots.ts`: local lookups.
- `package.json`: the `lps:sync` script, the `@resvg/resvg-js` dependency, and the new test files.
- `assets/fonts/`: the font and its licence.

**Web:**
- `components/MapView.tsx`: tiles, legend and attribution.
- `components/Snapshot.tsx`: caption (R7.3).
- `pages/Admin.tsx`: copy status (R6.4).
- `pages/PlotCode.tsx` and `pages/PlotDetail.tsx`: copy date and credit (R7.1, R7.4).
- `config.ts`: LPS app link (R7.2). The app is ArcGIS Experience Builder and its map widget is `widget_6`, so a location opens with `https://gis.apcrda.org/APCRDA/apps/lps/#widget_6=center:<lng>%2C<lat>%2C4326,scale:2000` (Esri's documented hash syntax; to be checked in the browser).
- `types.ts`: the status type.

**Root:** `vercel.json` (region), `README.md` (R8.1), `api/.env.example`.

## 12. Privacy, security and geospatial rules

- **Allow-list:** a constant per layer. `outFields` is built only from it, and a test asserts the exact `outFields` sent for each layer (R2.1).
- **Fixed sources:** a fixed host and fixed layer paths, refused otherwise (R2.2).
- **Nothing extra stored:** the stored columns are exactly the allow-listed fields plus derived geometry, and the zod schemas strip unknown attributes (R2.3).
- **Map stays anonymous:** tiles have no text, so hidden-code listings, whose pin sits on the plot, do not reveal their code (R5.2).
- **SQL safety:** the code and search input are limited to `[0-9A-Z-]` and always passed as parameters.
- **In India (R9.1):** the database is in Mumbai, the API is in Mumbai, and drawn images are kept off shared caches (R9.2).
- **No bulk access (R9.4):** no endpoint lists or exports plots. Lookups and searches are rate limited.

## 13. Performance targets

Measured on the local embedded database during development and on a Vercel preview in `bom1`.

| Operation | Target |
| --- | --- |
| Lookup by code | < 50 ms |
| Search | < 150 ms |
| Close or medium picture, first draw | < 1 s |
| Wide picture, first draw | < 1.5 s |
| Stored picture | < 50 ms |
| Tile draw (no CDN) | < 300 ms; typical tile ≤ 50 KB |
| Sync | 1–3 min, about 55 requests |

## 14. Testing

| Test file | Checks | Covers |
| --- | --- | --- |
| `lpsSync.test.ts` (fake ArcGIS HTTP server) | paging and `resultOffset`; exact `outFields` per layer; legend copied with fill patterns; a layer name, field or renderer mismatch fails with nothing written; count below 99% fails; shrink below 90% fails unless `--force`; empty optional layer passes; duplicates kept once and counted; a failure part-way leaves the old copy intact; a write that fails part-way is rolled back, keeping the old copy and its pictures (D11); a success replaces the copy and clears pictures; `--dry-run` writes nothing; the source-host check | R1, R2, R9.1 |
| `apcrda.test.ts` (rewritten; a small copy is written straight into `lps_*` by `lpsTestCopy.ts`) | lookup shape and values; village from `lpsvillage`; road sides and facing; nearby context distances; search; 404; `fetchedAt` is the copy date; status with and without a copy, including the legend of present zones and no APCRDA URLs; `APCRDA_LOOKUP=false`; lookup rate limit; picture routes return 800 × 600 PNGs with `private` caching, stored once, redrawn for a new copy, pruned; hidden-code plot gets only the wide view; approval pre-draws pictures and Admin redraws them; tiles return a 256 PNG with `private` caching, 404 outside zoom 14–19 or the tile grid, the transparent tile outside the extent; tiles use their own limit, not the general one; Admin stats | R3–R6, R9.2, R9.4 |
| `lpsRender.test.ts` | output is a PNG of the right size; level-of-detail choice; tiles have no `<text>`; close view has plot numbers; legend colours used as copied; hatched zones drawn as a pattern; case- and spacing-insensitive zone match; unknown zone drawn as outline only; wide frames fill plots without outlines; large parcels found by box and drawn first; zoom 11 tiles kept in memory; drawing version in tile URLs and picture keys | R4, R5, R7.5 |

**Manual checks**, recorded in `tasks.md`:
- With the network to APCRDA blocked, the Plot Code page, plot pages, Compare, Post property and map overlay all work (R6.6).
- The pictures and overlay look right and match the LPS app's colours.
- The negative-list check (R9.3) is done.

## 15. Rollout

**Local:**
1. Stop the dev server.
2. Run `npm run lps:sync`.
3. Start the dev server.
4. Check the pages.
5. Import the `Plots_Phase-1-5.xlsx` listings with `importPlots.ts`.

**Production, after R9.5 is met:**

*22 Dec 2026: replaced by `specs/2026-12-22-admin-system-page`, section 11. R9.1 and R9.5 are set aside (D5 there), and the copy is filled by pressing Update from APCRDA on the Admin page's System tab, not from a machine in India. Steps 1 and 6 were already done.*

1. Confirm Indian Entity status (open question 1) and complete the negative-list check (R9.3).
2. If needed, move Neon to `aws-ap-south-1` and set the Vercel region to `bom1` (R9.1).
3. Run `DATABASE_URL=<neon> npm run lps:sync` from a machine in India. This creates only the `lps_*` tables, so the live site is unaffected (R1.13).
4. Deploy. `migrate()` drops the old tables, and the features come on because a copy exists.
5. Check the site, including that responses come from `bom1` (the `x-vercel-id` header).
6. File or renew DST's annual self-certification (open question 4).
7. Re-run the sync whenever a refresh is wanted.

## 16. Risks

| Risk | Mitigation |
| --- | --- |
| APCRDA reorganises again | The sync fails loudly at the check step, and the site keeps serving the last good copy. Fix the layer table in code. |
| The legend changes or gains zones | It is copied on every sync, so it follows automatically. Unknown zones are drawn as outlines until the next sync. |
| The policy reading is wrong | Production waits for R9.5. R9 keeps the copy in India, off shared caches, unshared and free of negative-list attributes, which is the conservative reading. A lawyer can review the "Policy basis" section. |
| The font file is not bundled by Vercel | Resolve its path from `import.meta.url` so file tracing includes it, and check on a preview deploy. Fallback: draw digits as SVG paths. |
| `@resvg/resvg-js`'s native binary fails on Vercel | Fallback: `@resvg/resvg-wasm`, which has the same API shape. Check on a preview deploy. |
| Without the CDN, tiles cost more function time | The browser cache keeps repeat views free, and drawing is under 300 ms. Revisit with open question 3. |
| Storage on Neon's free tier | About 75 MB for the copy (measured locally). Pictures are cleared on each sync and pruned after 180 days. |
| APCRDA edits data during a sync, so pages shift | Order by `objectid`, store by `objectid`, and require at least 99% of the count. |
| A repeated code is several separate parcels (D8) | A lookup shows the first parcel only. The 36 affected codes are government, park and reserve parcels, not plots for sale. Revisit if a listed plot is affected. |
