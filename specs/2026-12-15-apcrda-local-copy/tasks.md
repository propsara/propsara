# APCRDA local copy: tasks

**Status:** Approved 15 Dec 2026, in progress
**Requirements:** [requirements.md](requirements.md) · **Design:** [design.md](design.md)

Work top to bottom. Each task lists the requirements it covers and how to tell it is done. Tick it when done. Phases 1–5 are development and local use. Phase 6 is production and waits for R9.5.

## Phase 1: Storage and sync

- [x] **T1 Schema.** Add `LPS_SCHEMA` (in `lpsStore.ts`) for `lps_plots`, `lps_blocks` (removed later, D9), `lps_features`, `lps_sync` (with `legend`) and `lps_pictures`, and run it from `migrate()`. Do not drop the old tables yet.
  *Covers R1.13. Done when:* the API starts, the tables exist, and the existing tests pass.
- [x] **T2 Sync: guards, check and download.** Write `lpsSync.ts` with:
  - the fixed layer table and per-layer allow-lists;
  - the source-host, dev-server and Neon-region guards (the last two removed 17 Dec 2026, see R1.12 and R9.1);
  - checks on layer names, fields and the renderer, then taking the legend from the renderer;
  - counts, and the paged download with delay and retries;
  - zod validation and the staging tables (replaced by download-first, D11).

  *Covers R1.2–R1.5, R1.12, R2.1, R2.2, R9.1. Done when:* the sync tests for guards, paging, `outFields`, the legend, mismatches and retries pass.
- [x] **T3 Sync: derive, check and swap.** Add centres, extent, largest plot half-size, block hulls with their most common zone (removed later, D9), duplicate handling, the 99%/90% checks with `--force`, the single-transaction swap that stores the legend and clears pictures, the `lps_sync` record, the failure path, and `--dry-run`.
  *Covers R1.6–R1.11. Done when:* all of `lpsSync.test.ts` passes.
- [x] **T4 First real sync (local).** Stop the dev server, run `npm run lps:sync -- --dry-run`, then `npm run lps:sync`.
  *Done when:* the report shows about 98,480 plots and 41 legend zones, and storage size is noted. Write the actual numbers here.
  *16 Dec 2026, 10:20 IST:* blocked for half an hour: APCRDA's GIS portal was down and every service answered `503`.
  *16 Dec 2026, 10:55–11:20 IST:* done. What the real data showed, and what changed:
  - `BBAS_GISMAP/0` (allotted lands) still counts 0 but answers any data query with `400 Failed to execute query`, so empty layers are no longer queried.
  - 19,251 parcels have no code, and 49 repeat a code (D8). They were silently dropped at first; now every parcel is stored for drawing, keyed by `objectid`.
  - Placeholder block numbers made block outlines up to 18 km wide, and large parcels (up to 2.4 km) made one search pad too big. Block outlines now use ordinary-size parcels with real numbers, and large parcels are found by bounding box.
  - Each sync's `DELETE` left the old copy as dead rows (the plots table grew to 216 MB after three syncs), so the swap now uses `TRUNCATE`.
  - Result (version 4): 98,480 of 98,480 records read in 63 requests and about 65 s. 98,479 parcels stored (79,179 with a code, 19,251 without, 49 repeats; 1 without an outline), 52 roads, 25 burial grounds, 28 water bodies, 0 allotted lands. 41 legend zones, of which 38 are used, all matching exactly. Storage: 75 MB for plots, 0.1 MB for the rest, and it stays there after repeated syncs. The swap takes about 1.3 s.

## Phase 2: Lookups from the copy

- [x] **T5 Lookups.** Rewrite `loadPlot` and `searchCodes` on top of `lps_*`, with nearby context from `lps_features`, `fetchedAt` set to the copy date, and the 404 message. Delete the live-fetch code.
  *Covers R3.1–R3.5. Done when:* the rewritten `apcrda.test.ts` lookup tests pass.
- [x] **T6 Status and switch.** Add `enabled` (`APCRDA_LOOKUP` not false and the copy has plots, cached 60 s), the new `/status` shape with the legend, and the `APCRDA_GIS_ROOT` and `APCRDA_LOOKUP` config changes.
  *Covers R6.1–R6.3. Done when:* the status tests pass.
- [x] **T7 Lookup rate limit.** 300 an hour per visitor on `/:code` and `/search`.
  *Covers R3.6, R9.4. Done when:* the test passes.
- [x] **T8 Importer.** Make `importPlots.ts` use the local `loadPlot`, with `--delay` defaulting to 0 and `--images` drawing pictures locally.
  *Covers R3.7. Done when:* a dry run on the spreadsheet JSON makes no network calls and finishes in seconds.
  *16 Dec 2026:* code done: it uses the local `loadPlot`, `--delay` defaults to 0, `--images` draws locally, and it refuses to run without a copy.
  *16 Dec 2026, check:* dry run of the spreadsheet JSON (425 rows) on a copy of the local database with the listings removed, so every row was looked up: 418 to insert, 0 skipped, 1 without a map position, in 1.7 s including start-up. A preload that logs every DNS lookup and `fetch` of the process, and blocks `*.apcrda.org`, recorded no network calls.

## Phase 3: Drawing

- [x] **T9 Renderer.** Add `@resvg/resvg-js` (check its current API in its docs first) and the Noto Sans font with its licence. Write `renderFrame` with level of detail, colours from the copied legend (exact match, then case- and spacing-insensitive match, then outline only), the other layers' styles, labels, and the transparent mode.
  *Covers R4.2, R4.3, R5.2, R5.3, R7.5. Done when:* `lpsRender.test.ts` passes.
- [x] **T10 Pictures.** Rewrite `loadSnapshot` on the renderer and `lps_pictures`, keeping the hidden-code rule. Use `private` caching, and update `warmApcrda`, `refreshApcrda` and pruning.
  *Covers R4.1, R4.4–R4.6, R6.5, R9.2. Done when:* the picture tests pass and close, medium and wide pictures look right in the browser next to the LPS app.
  *16 Dec 2026:* code and tests done, including a credit line on each picture.
  *16 Dec 2026, check:* compared with the LPS app at three places (see T13). Pictures use the same drawing as tiles. All 417 listing pictures load on cards, plot pages and Compare; the wide views show villages hatched after the D10 fix.
- [x] **T11 Tiles.** Add the tile route, the transparent tile outside the extent, `private` cache headers, and the tile limiter (with the general limiter skipping tiles).
  *Covers R5.1, R5.3–R5.6, R9.2. Done when:* the tile tests pass.
- [x] **T12 Drop the old tables.** Have `migrate()` drop `apcrda_cache` and `apcrda_snapshots`.
  *Covers D5. Done when:* the API starts cleanly on a database that still has them.
  *16 Dec 2026:* checked on the local database, which still had them: the API started, dropped both, created the `lps_*` tables, and `/status` reported off with no copy. Plots and users were untouched.

## Phase 4: Web

- [x] **T13 Map overlay.** In `MapView.tsx`, switch to our tile URL from `/status`, add the collapsible "Zones" legend from `status.legend`, and set the attribution with its link. Remove `ApcrdaTiles`.
  *Covers R5.1, R5.7, R7.4. Done when:* the overlay shows at zoom 11–19, filled plots then outlines, the network tab shows no `gis.apcrda.org` requests, and the legend matches the LPS app.
  *16 Dec 2026:* code done (`L.tileLayer` from `/status`, "Zones" legend, linked attribution with the copy date; `ApcrdaTiles` removed).
  *16 Dec 2026, browser check (headless Chrome, and the user's own browser):*
  - Requests went only to our API, OpenStreetMap tiles and Google Fonts; none to `gis.apcrda.org`. The legend lists the 38 zones present. The attribution names APCRDA and the copy date.
  - The user saw diagonal lines and white boxes at zoom 14–15, where block outlines were drawn. Causes: blocks of one zone were drawn as a single even-odd path, so overlaps were cut out and every outline was drawn over every fill; and convex hulls of L-shaped blocks cut across streets. Fixed by drawing the plots themselves, filled without outlines (D9); `lps_blocks` and the hull code are gone.
  - The user had to zoom in twice before the overlay showed: the search map opens at zoom 12 and tiles started at 14. Tiles now start at 11, with a "Zoom in to see the plots" hint below that.
  - Tiles cached under `?v=<copy>` kept showing the old drawing, so tile URLs and picture keys now carry a drawing version as well. Picture URLs (cards, plot pages, Compare, the Plot Code page) carry it too, because browsers keep pictures for a day.
  - All plots' pictures were then drawn ahead (`warmApcrda`'s choice per plot: the wide view for hidden codes, all three otherwise): 417 pictures in 95 s, 73.7 MB (about 177 KB each; the largest 234 KB). Plot 196 (`5-324-4877-8-32`) has no APCRDA record. Picture size matters for Neon's 0.5 GB: see T17.
  - *Side by side with the LPS app* at three places (Thullur `13-535-2974-11-C18`, Kuragallu `20-678-3530-4-D58`, Sakhamuru `15-584-1291-20-L25`), at the LPS app's scale 1:2,000 against our zoom 18 and 1:8,000 against zoom 16. Plot shapes, blocks, roads, water and zone colours match. The LPS app also labels plots and roads; the overlay has no labels, by design (R5.2).
  - One difference, fixed: the LPS app draws villages (`R1-Village planning zone`, 807 parcels) with black diagonal hatching, and we filled them solid black, because the sync kept only each zone's colour. The sync now keeps the fill pattern, the renderer draws hatches as an SVG pattern, and the legend swatch shows it (D10). Drawing version 3. Re-synced (copy 5: 63 requests in 64 s) and redrew the 417 listing pictures (103 s, 76.2 MB). The village at Sakhamuru now matches the LPS app, with the map showing between the lines.
- [x] **T14 Wording, credit and links.** Copy-date wording and APCRDA credit on the Plot Code page and plot pages, the download caption, and the LPS app link (check whether it can open at a location).
  *Covers R7.1–R7.4. Done when:* checked in the browser.
  *16 Dec 2026:* code done on the Plot Code page, plot pages, picture caption and download, and the Legal page (lookups no longer go to APCRDA). The LPS app link opens at the plot with `#widget_6=center:<lng>%2C<lat>%2C4326,scale:2000`.
  *16 Dec 2026, check:* the Plot Code page and plot pages show the source line with the copy date ("made 16 Dec 2026"), the GIS @ Amaravati link, and "Open in APCRDA interactive map". The picture note reads "First pictures are drawn by PropSara from APCRDA's LPS records. The ring marks the plot." Opening the link at three plots, the LPS app centred on each plot at 1:2,000.
- [x] **T15 Admin.** Show copy status in the stats, and relabel the refresh action "Redraw pictures".
  *Covers R6.4, R6.5. Done when:* checked in the browser.
  *16 Dec 2026:* code done: copy date, plot count, a warning when the last sync failed, pictures stored, and "Redraw pictures".
  *16 Dec 2026, check:* Admin shows "APCRDA copy of 16 Dec 2026, 11:08 am: 98,479 plots, 79,179 with a plot code. Pictures stored: 438 (77.5 MB)." A plot page signed in as admin shows the "Redraw pictures" button.

## Phase 5: Finish (local)

- [x] **T16 Offline check.** Block `gis.apcrda.org` (for example with a hosts entry pointing it at 127.0.0.1), then use the Plot Code page, a plot page, Compare, Post property and the map overlay.
  *Covers R6.6. Done when:* everything works. Record the result here.
  *16 Dec 2026, result: passed.* Instead of a hosts entry (which needs an administrator password), APCRDA was blocked in both places it could be reached from: the API and web servers ran with a preload that fails any DNS lookup or `fetch` of `*.apcrda.org` and logs every host the processes contact, and the browser aborted any request to `apcrda.org`.
  - Plot Code page (`13-535-2974-11-C18`): details, picture and source line shown.
  - Plot page: all 8 pictures (3 of the plot, 5 nearby listings) loaded; APCRDA record section shown.
  - Compare (3 plots): pictures and "Facing (from road side)" shown.
  - Post property: entering the code filled village, type, facing, size, map pin and title.
  - Search map overlay: all tiles loaded at zoom 12 and 14; legend and attribution shown.
  - Admin: copy status shown.
  - The servers contacted only `localhost`; the browser only our server, OpenStreetMap tiles and Google Fonts. No request tried to reach APCRDA.
  - Found on the way and fixed: Post property's message showed the size unrounded ("999.99676546 sq.yd"); it now shows whole square yards, as the size field does.
- [x] **T17 Performance check.** Time the operations in design section 13 locally.
  *Done when:* they are within target, or any misses are noted here with a plan.
  *16 Dec 2026, synthetic preview (not the real check):* 97,200 generated plots in 12 dense townships, in an in-memory database on an M-series Mac. Median times: lookup < 1 ms, search 21 ms, close / medium / wide first draw 28 / 112 / 11 ms, stored picture 17 ms, tiles z14–z19 2–15 ms (4–28 KB). The medium picture is the largest at 235 KB. Repeat with the real copy after T4.
  *16 Dec 2026, real copy (98,479 plots), on a copy of the local database, 12 listed plots as the sample:*

  | Operation | Target | Median | Slowest | Size |
  | --- | --- | --- | --- | --- |
  | Lookup by code | < 50 ms | 1 ms | 1 ms | |
  | Search | < 150 ms | 28 ms | 33 ms | |
  | Close picture, first draw | < 1 s | 26 ms | 73 ms | 44 KB (max 73) |
  | Medium picture, first draw | < 1 s | 63 ms | 89 ms | 208 KB (max 259) |
  | Wide picture, first draw | < 1.5 s | 211 ms | 274 ms | 172 KB (max 230) |
  | Stored picture | < 50 ms | 11 ms | 18 ms | |
  | Tile z11 | < 300 ms | 449 ms | 535 ms | 39 KB |
  | Tile z12 | < 300 ms | 451 ms | 554 ms | 95 KB |
  | Tile z13 | < 300 ms | 172 ms | 237 ms | 64 KB |
  | Tile z14 | < 300 ms | 72 ms | 118 ms | 32 KB |
  | Tiles z15–z19 | < 300 ms | 6–29 ms | 37 ms | 8–36 KB |
  | Sync | 1–3 min | 63–77 s over 5 runs | | 63 requests |

  - **Misses:** tiles at zoom 11 and 12 take about 0.5 s to draw, and zoom 12 tiles are 95 KB against a typical 50 KB. Only 16 tiles cover the copy at those zooms, each drawn once per server and then kept in memory, so a visitor waits once at most. On Vercel each new function instance draws them again. Plan: watch it on the preview deploy (T23); if it is slow there, store zoom 11–13 tiles in `lps_pictures` like pictures (46 tiles, about 1 MB).
  - **Storage:** 417 listing pictures take 76 MB, on top of the copy (about 75 MB). The medium view is the largest (about 210 KB). Neon's free plan has 0.5 GB, so this fits, but pictures grow with listings: about 180 KB a listing with a hidden code, about 430 KB with all three views. Reducing PNG colours could halve that if needed.
- [x] **T18 Docs.** Update the README (sync section, settings, storage, the hosting rules, production order) and `api/.env.example`.
  *Covers R8.1.*
  *16 Dec 2026:* README section rewritten (sync, what is shown, the rules, settings, production order with Mumbai hosting) and `api/.env.example` updated.
- [x] **T19 Import the spreadsheet.** Run `importPlots.ts` on `Plots_Phase-1-5.xlsx` (427 rows, 420 unique codes) as admin (user 1), status approved, codes hidden. Review the skipped and flagged lists, then apply.
  *Done when:* the listings show on the site with map positions and pictures.
  *16 Dec 2026:* applied with two rows left out at the user's request (`26-793-3886-41-A3` and `26-793-3886-45-A3`, whose sheet details are swapped relative to APCRDA's). 418 listings, approved, codes hidden, owner admin: 276 Residential and 142 Commercial in 23 villages. 417 have a map position and pictures; `5-324-4877-8-32` (listing 196) is not in APCRDA's records and is probably `5-324-4877-8-B2` (same size, 270 sq.yd), so it has neither.

## Phase 6: Production (waits for R9.5)

- [x] **T20 Indian Entity.** Record the answer to open question 1 here. *Owner: business.*
  *Answer (15 Dec 2026):* yes, the business is an Indian Entity as defined in clause 3(f) of the DST guidelines.
- [x] **T21 Negative-list check.** Get DST's current negative list of sensitive attributes. Its PDFs have moved, so check the [DST geospatial portal](https://geospatial.dst.gov.in/Guidelines.aspx). Compare it with the copied attributes and record the result here.
  *Covers R9.3.*
  *16 Dec 2026:* done by the business (confirmed by the user).
- [ ] ~~**T22 Hosting in India.** Find the current Neon region and Vercel function region. Move Neon to `aws-ap-south-1` if needed, and pin the API service to `bom1` in `vercel.json` (check the syntax in Vercel's docs).~~ **Set aside by the user on 22 Dec 2026** (`specs/2026-12-22-admin-system-page`, D5).
  *Covers R9.1. Done when:* a preview deploy's `x-vercel-id` shows `bom1`.
  *16 Dec 2026:* Neon is in Mumbai (done by the business, confirmed by the user). Still to do: pin the API to `bom1` and check a preview deploy.
  Vercel's docs (checked 16 Dec 2026): functions run in `iad1` (Washington, D.C.) unless set otherwise; `regions` in `vercel.json` overrides the Function Region in Project Settings; Hobby plans may pick any single region; static files are served from every region whatever the setting. In services mode, runtime keys such as `functions` belong inside a service, so check on the preview that a top-level `regions` applies to the API service.
- [ ] **T23 Production sync and deploy.** Follow design section 15, production steps 3–5. *22 Dec 2026: now done from the Admin page's System tab, `specs/2026-12-22-admin-system-page`, T9, which also covers the check of pictures and tiles below.*
  Also check on the preview deploy that pictures and tiles draw. Two parts are new to the Vercel bundle: resvg's native Linux binary, an optional dependency picked per platform, and the font file `api/assets/fonts/NotoSans-Regular.ttf`, which resvg reads by path. If the font is missing from the function, add it with the API service's `includeFiles` setting in `vercel.json` (check the syntax in Vercel's docs).
- [x] **T24 Self-certification.** File or renew DST's annual self-certification for the business. *Owner: business (open question 4).*
  *16 Dec 2026:* done (confirmed by the user).
- [x] **T26 Download first, then one transaction (D11).** Add `db.transaction()` to the `Db` wrapper with a test. Rewrite the sync to keep rows in memory and write them in one transaction, with no staging tables. Switch `importPlots.ts` to `db.transaction()`: its separate `BEGIN` and `COMMIT` calls could run on different pooled connections against Neon.
  *Covers R1.6, R1.11. Done when:* the sync tests pass, including a write that fails part-way and leaves the old copy, and a real local sync records its peak memory and how long the write locks the copy.
  *17 Dec 2026:* code and tests done (66 pass, including the rollback test and a `db.transaction` test). The real sync is blocked: APCRDA renamed the plot layer overnight from `LPSVILLAGE` to `LPS Village` (same place, `ONLINEGISMAP/MapServer/6`; fields, geometry and legend unchanged). The sync stopped as designed (R1.4), changed nothing, and recorded the failure. The user chose to expect the new name exactly, so a later rename stops the sync again for a person to check.
  *Real sync, 17 Dec 2026 (copy 7):* 63 requests in 68 s; 98,479 plots, 79,179 with a code. The write (one transaction) took 5.5 s on the local database, against 1.4 s for the old swap; on Neon it is not yet measured. Peak memory 512 MB for the whole process, of which about 340 MB is there before the download starts (mostly the embedded database, which a Neon run does not load), so the copy in memory adds about 170 MB.
  *APCRDA also restyled the layer:* the legend now has 40 entries. `R2-Low density zone` and `S1-Government zone` are gone (no plot uses them), and `U2-Road Reserve zone` is new (no plot uses it). Most zones lost their thin black outline, others now have grey 0.4 pt outlines, and road reserves (`U2- Road reserve zone`, 5,449 parcels) went from white to fully transparent. Every plot's zone still has a legend entry. Because a zone with no fill is drawn with an outline in wide frames, road reserves now get thin brown outlines: wide pictures average 371 KB against 172 KB before (417 pictures, 158 MB). The user decided to draw them as nothing (D12, T27).
- [x] **T27 Zones with no fill and no outline are not drawn (D12).** In `zoneStyle` and `frameSvg`, skip a legend zone with neither a fill nor an outline at every zoom; keep the outline for zones missing from the legend. Leave such zones out of the map legend. Bump `RENDER_VERSION` to 4 and redraw the stored pictures.
  *Covers R7.5, D12. Done when:* render and status tests cover it, all tests pass, and the wide pictures are back to about their size before 17 Dec.
  *17 Dec 2026:* 67 tests pass. `RENDER_VERSION` is 4 (URLs now `v=7.4`). 417 pictures redrawn in 99 s: 71.7 MB, largest 223 KB (before the restyle: 76.2 MB). The map legend lists 37 zones and no longer lists road reserves; `SU2 - Road Network` (no fill, black outline) is still drawn and listed.
- [x] **T28 Overlay on by default (R5.1).** In `MapView.tsx`, tick the "APCRDA LPS plots" checkbox when the control is added, and show the tiles and the legend straight away. Applies to every map with the overlay: Search, plot pages and the Plot Code page.
  *Covers R5.1. Done when:* each of those maps opens with the box ticked, tiles loading and the legend available, and unticking still removes them.
  *17 Dec 2026, checked in a browser:* Search (12 tiles), a plot page (12) and the Plot Code page (9) open ticked, with the Zones legend available; unticking on Search removes the tiles and the legend. Web `tsc` is clean.
- [ ] **T25 Close the spec.** Every criterion has a passing test or a recorded manual check. Set status to `Done` here, in the requirements and design, and in `specs/README.md`.
