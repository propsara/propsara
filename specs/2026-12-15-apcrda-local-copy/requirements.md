# APCRDA local copy: requirements

**Status:** Approved 15 Dec 2026, in progress
**Date:** 15 Dec 2026
**Design:** [design.md](design.md) · **Tasks:** [tasks.md](tasks.md)

## Context

PropSara reads APCRDA's public GIS map service live for five things:

1. Plot details by plot code (Plot Code page, Post property form, plot pages, Compare, the bulk importer).
2. Search by the last parts of a code (`2974-11-C18`).
3. Nearby context: allotted lands, burial grounds and water bodies.
4. Plan-view pictures of the area around a plot (close, medium, wide), also used as listing thumbnails.
5. The "APCRDA LPS plots" overlay on our maps, which the browser loads straight from APCRDA.

In late 2026 APCRDA reorganised the service, and every one of these broke:

- **Layer gone:** the plot layer the app used (`ONLINEGISMAP/MapServer/7`) no longer exists ("Layer not found").
- **Field removed:** plot records no longer have a `village` field, and the app still asks for it.
- **Layer emptied:** the "Allocated Lands" layer is empty.
- **Map link dead:** the "Open in APCRDA interactive map" link (`gis.apcrda.org/lps/index.html`) returns 404.

APCRDA's public LPS app, "GIS @ Amaravati" (`gis.apcrda.org/APCRDA/apps/lps`, linked from their website), now shows plots from `ONLINEGISMAP/MapServer/6`. That layer has 98,480 plots and the zone legend users see in the app.

We want to stop depending on APCRDA's live service. We will keep our own copy of the layers, refresh it when we choose, and draw the pictures and the map overlay ourselves, in the LPS app's colours. We will do this within the published national geospatial rules (see "Policy basis").

## Goals

- Every APCRDA-based feature keeps working when APCRDA's service is down, slow or reorganised.
- A refresh is one command, and a failed refresh never damages the copy the site is using.
- Personal data in APCRDA's layers is never downloaded, stored or shown.
- The map overlay shows no per-plot details to users.
- The copy meets the conditions of India's geospatial data guidelines, and APCRDA is credited as the source.

## Non-goals

- Clickable or hoverable plots, or any per-plot text (numbers, codes, sizes) on the map.
- Showing zoning on plot pages. The copy stores the zone for colouring only; showing it can come later.
- Automatic or scheduled refreshes, or a refresh button in Admin.
- Survey parcels, R1 zone boundaries and other layers not listed in R1.2.
- Offering the copy for download or through a bulk API.

## Requirements

### R1 Copying APCRDA's layers (sync)

- **R1.1** The system shall provide a command, `npm run lps:sync` (run in `api/`), that copies APCRDA's layers into the database named by `DATABASE_URL`, or into the local embedded database when `DATABASE_URL` is not set. *(22 Dec 2026: an admin can also start the same sync from the Admin page's System tab; `specs/2026-12-22-admin-system-page`, R2.2.)*
- **R1.2** The sync shall copy the LPS plots, roads, burial grounds and water bodies from the LPS app's service, and allotted lands from the service that holds them. The exact layers are fixed in the design (section 2).
- **R1.3** The sync shall copy the plots layer's legend: each zone's label, fill colour and outline colour.
- **R1.4** Before downloading, the sync shall check each layer's name, that every field it needs exists, and that the legend is keyed on the zone field. If anything differs it shall stop, change nothing, and say what is wrong and which layers the service does have.
- **R1.5** The sync shall download in pages no larger than the layer allows, pause between requests (1 second by default, set with `--delay`), and retry a failed request up to 3 times before giving up.
- **R1.6** When the download is complete and checked, the sync shall replace the stored copy and legend in a single transaction. Anyone reading the copy sees either the whole old copy or the whole new one, never a mix.
- **R1.7** If the plots downloaded are fewer than 99% of the count APCRDA reports, the sync shall stop without changing the copy. The same applies if they are fewer than 90% of the plots in the current copy, but `--force` skips that second check.
- **R1.8** Layers other than plots may be empty without failing the sync. The allotted lands layer is empty today.
- **R1.9** Every parcel in APCRDA's plot layer shall be kept for drawing, including those with no plot code (road reserves, parks, vacant plots). If a plot code appears more than once, the first record shall be the one looked up by that code, and the others shall be drawn only. The sync shall report how many parcels have a code, how many have none, and how many repeat a code. *(Revised 16 Dec 2026 after the first real sync: see D8.)*
- **R1.10** Every run shall be recorded: when it started and ended, the source, rows per layer, and whether it succeeded, with the error if it failed.
- **R1.11** `--dry-run` shall download and check everything, then stop without changing the stored copy or recording a run.
- **R1.12** ~~When the target is the local embedded database and the local API is running, the sync shall refuse to start and tell the user to stop the dev server first.~~ *(Removed 17 Dec 2026 at the user's request. The README still says to stop the dev server before a local sync, because the embedded database supports only one process at a time.)*
- **R1.13** The sync shall be able to run against a database before the new code is deployed there, without breaking the version that is live.

### R2 Personal data

- **R2.1** The sync shall request only the fields on a fixed allow-list (design, section 2). The plots layer also holds Aadhaar numbers, farmer names, buyers' names, mobile numbers and addresses, and registration details. None of these, and no field outside the allow-list, shall ever be requested.
- **R2.2** The sync shall read only the layers fixed in the design, on `gis.apcrda.org`. It shall never read other services or APCRDA's test and migration copies.
- **R2.3** Nothing outside the allow-list shall be stored, logged or returned by the API.

### R3 Lookups from the copy

- **R3.1** `GET /api/apcrda/:code` shall return the plot's details from the copy, in the same response shape as today, without contacting APCRDA.
- **R3.2** `GET /api/apcrda/search?q=` shall return up to 20 plots whose code contains the given parts, from the copy.
- **R3.3** Nearby burial grounds and water bodies (within 1 km) and allotted lands (within 1.5 km) shall be worked out from the copy.
- **R3.4** An unknown code shall return 404 with "No plot found with that code in APCRDA records".
- **R3.5** The response shall say when the copy was made.
- **R3.6** Lookups and searches shall be rate limited per visitor, to make bulk copying of our copy slow.
- **R3.7** The bulk importer (`importPlots.ts`) shall use the copy and make no requests to APCRDA.

### R4 Plan-view pictures

- **R4.1** Our server shall draw the close, medium and wide pictures from the copy, using the same frames, size (800 × 600) and plot-outline pixel coordinates as today. The web pages that show them need no changes.
- **R4.2** Pictures shall colour each plot by its zone using the LPS legend, with its fill patterns as well as its colours (a hatched zone is drawn hatched), and show roads, water bodies, burial grounds, and allotted lands with their names. Plot numbers shall appear in the close view only.
- **R4.3** The wide view shall draw every plot filled with its zone colour but without plot outlines, so neighbouring plots merge into blocks and the streets between them show as they are. *(Revised 16 Dec 2026: block outlines were dropped, see D9.)*
- **R4.4** Plots with a hidden plot code shall still get only the wide picture, by listing id (the current rule).
- **R4.5** A picture shall be stored after it is first drawn, cleared after each successful sync, and deleted after 180 days, to be drawn again on demand.
- **R4.6** Picture URLs and the PNG format shall stay as they are today.

### R5 Map overlay

- **R5.1** The maps' "APCRDA LPS plots" checkbox shall show plot outlines drawn by our server as 256-pixel map tiles. The browser shall make no requests to APCRDA. The checkbox shall be ticked when a map opens, so the overlay is on by default; the visitor can untick it. *(Revised 17 Dec 2026 at the user's request: it started unticked.)*
- **R5.2** Tiles shall colour plots by zone using the LPS legend, and show roads, water bodies and burial grounds. They shall have no plot numbers, codes or other per-plot text, and plots shall not respond to clicks or hovering.
- **R5.3** Tiles shall be available from zoom 11 to 19, so the overlay shows at the zoom the maps open at: filled plots without outlines at zoom 11–15, plot outlines from zoom 16. When the map is zoomed out past zoom 11, the checkbox shall say to zoom in. *(Revised 16 Dec 2026: was 14 to 19 with blocks, see D9.)*
- **R5.4** The tile URL shall include the copy's version and the drawing's version, so a new copy or a change to the drawing gets new URLs. Browsers may cache tiles for 7 days. Shared caches (the CDN) shall not store them (R9.2).
- **R5.5** Tiles outside the area the copy covers shall come back as an empty, transparent tile.
- **R5.6** Tiles shall not count towards the general API rate limit. They get their own, more generous limit.
- **R5.7** When the overlay is on, a collapsible legend shall list the zones present in the copy, with the LPS legend's labels, colours and fill patterns.

### R6 Availability, status and Admin

- **R6.1** APCRDA features shall be available whenever the copy has plots, unless `APCRDA_LOOKUP=false`.
- **R6.2** With no copy, the site shall work normally and hide APCRDA features, as it does today when they are switched off.
- **R6.3** `GET /api/apcrda/status` shall return whether the features are on, the copy date, the plot count, the tile URL template, the zoom range and the legend. It shall contain no APCRDA service URLs.
- **R6.4** The Admin page shall show the copy date, plot count, the last sync's outcome, and how many pictures are stored and their size. *(22 Dec 2026: moved to the Admin page's System tab, with the last 10 runs; the Admin page shows a notice when there is no copy or the last run failed. `specs/2026-12-22-admin-system-page`, R2.1, R2.7, R2.10, R4.)*
- **R6.5** The Admin "Refresh APCRDA data" action on a plot shall redraw that plot's pictures from the copy.
- **R6.6** With APCRDA's service unreachable, every feature in R3–R5 shall keep working.

### R7 Wording, links and acknowledgement

- **R7.1** The Plot Code page and plot pages shall say the details come from PropSara's copy of APCRDA records, with the copy date. The existing "indicative, confirm with APCRDA" wording stays.
- **R7.2** "Open in APCRDA interactive map" shall open APCRDA's current LPS app.
- **R7.3** The caption on downloaded pictures shall say they were drawn by PropSara from APCRDA records, with the copy date.
- **R7.4** Wherever APCRDA data is shown (the details panel, pictures, the map overlay's attribution and legend), APCRDA shall be prominently acknowledged as the source, with a link to their LPS app where there is room.
- **R7.5** APCRDA's values and legend colours shall be shown as copied, without changes.

### R8 Documentation and tests

- **R8.1** The README shall explain the sync command, its settings, how much storage it takes, the hosting rules in R9, and the order of steps for a production rollout.
- **R8.2** Automated tests shall cover R1–R6 and R9.1–R9.4. Each test names the criterion it checks.

### R9 Geospatial rules (see "Policy basis")

- **R9.1** The copy shall be stored and processed only in India. That means the production database in an Indian region (Neon `aws-ap-south-1`, Mumbai) and the API that reads it and draws from it in an Indian region (Vercel `bom1`, Mumbai). *(Revised 17 Dec 2026 at the user's request: the sync no longer checks the database's region itself. The region is set when the database is created; see T22.)* *(Set aside by the user on 22 Dec 2026: `specs/2026-12-22-admin-system-page`, D5. The API runs in Vercel's default region, `iad1` (Washington); the database stays in Mumbai.)*
- **R9.2** Pictures and tiles drawn from the copy shall be marked so shared caches do not store them (`Cache-Control: private`). Only the visitor's browser caches them. This may be relaxed only after a documented review (open question 3).
- **R9.3** No attribute on DST's negative list of sensitive attributes shall be copied or drawn. Before the first production sync, the copied attributes (plot zones, plot numbers, roads, water bodies, burial grounds, allotted lands) shall be checked against the current list, and the result recorded in `tasks.md`.
- **R9.4** The copy shall not be offered for bulk download or shared with any foreign entity. Visitors get single lookups (rate limited, R3.6) and drawn pictures only.
- **R9.5** The copy shall not go to production until open question 1 is answered yes and R9.1 and R9.3 are done. Development and local use do not wait. *(Set aside by the user on 22 Dec 2026, with R9.1: `specs/2026-12-22-admin-system-page`, D5. Open question 1 and R9.3 were already done.)*

## Policy basis

This is what governs keeping and showing a copy of APCRDA's LPS data, from published documents as of 15 Dec 2026. It is not legal advice.

**1. DST Guidelines on Geospatial Data, 15 Feb 2021** (F.No.SM/25/02/2020 (Part-I); [text](https://onlinemaps.surveyofindia.gov.in/GeospatialGuidelines.aspx), [PIB release](https://pib.gov.in/PressReleasePage.aspx?PRID=1698196)). DST is the Department of Science and Technology.
- **4(ii)(1):** no "prior approval, security clearance, license or any other restrictions" on collecting, storing, publishing or digitising geospatial data and maps in India. Anyone is "free to process the acquired Geospatial Data, build applications and develop solutions… by way of selling, distributing, sharing… publishing". "Self-certification will be used to convey adherence."
- **4(xi):** "All Geospatial Data produced using public funds, except the classified geospatial data collected by security/law enforcement agencies, shall be made easily accessible for scientific, economic and developmental purposes to all Indian Entities and without any restrictions on their use." It is free to government agencies and at "fair and transparent pricing" to others. APCRDA's LPS plot data is publicly funded and not classified, and APCRDA already serves it publicly at no charge.
- **3(f) "Indian Entity":** an Indian citizen, or an Indian company or LLP owned or controlled by resident Indian citizens, among others.
- **4(iv), 4(vii):** the threshold is 1 m horizontal accuracy. Data finer than that "can only be created and/or owned by Indian Entities and must be stored and processed in India". LPS plot boundaries are survey-grade, so we treat them as finer than the threshold (R9.1).
- **4(iii):** a negative list of sensitive attributes that may not be marked on any map (R9.3).

**2. DST self-certification** ([portal](https://geospatial.dst.gov.in/IndianEntityTermsandCondition.aspx)). An entity certifies each year that it complies. Points that apply to us:
- **3:** no negative-list attributes are acquired or marked on maps.
- **5:** finer-than-threshold data is not shared with foreign entities.
- **8:** that data is "only stored and processed on a domestic cloud or on servers physically located within the territory of India".
- **9:** it is not exported.

**3. National Geospatial Policy 2022** (S.O. 6095(E), 28 Dec 2022; [PIB summary](https://pib.gov.in/PressReleasePage.aspx?PRID=2005538)). It builds on the 2021 guidelines and treats geospatial data collected with public funds as something to be made easily available to businesses and the public. *The gazette text was not read; summary only.*

**4. Andhra Pradesh G.O.Ms.No.6, ITE&C, 17 Mar 2026** ([PDF](https://apsac.ap.gov.in/wp-content/uploads/2026/03/2026ITC_40920_MS6_E.pdf)). It makes APSAC (the AP Space Applications Centre) the state's geospatial nodal agency and custodian, and says spatial data sharing happens "in accordance with Government policies and national geospatial guidelines". It adds no separate rule on public reuse.

**5. APCRDA's own terms** (website footer).
- **Copyright Policy:** website material "may be reproduced free of charge after taking proper permission by sending a mail to us", reproduced accurately, not in a misleading context, with the source "prominently acknowledged".
- **Terms of Use:** the content is not a statement of law, users should verify with the departments, and APCRDA accepts no liability.
- **GIS services and the LPS web map:** they state no licence. The licence fields are empty, and the copyright fields hold only internal labels.

**Reading.**
- The national guidelines say APCRDA's publicly funded geospatial data should be open to Indian Entities without restrictions on use, and that no licence or prior approval is needed to store, process and publish maps from it.
- APCRDA's website copyright policy is a generic notice, the standard one Indian government websites use, and asks for permission. It does not mention geospatial data.
- We meet its substantive conditions (accuracy, no misleading use, prominent acknowledgement) through R7.4, R7.5 and R7.1.
- The remaining conditions are the national ones: Indian Entity status, storage and processing in India, the negative list, and no export. R9 covers them, and the self-certification records them.

## Decisions

| # | Decision | Why |
| --- | --- | --- |
| D1 | The map overlay uses server-drawn picture tiles, not clickable shapes | No per-plot details for users. It also reuses the picture renderer and is light on phones. |
| D2 | Refreshes run as a manual command | Simple and visible. A full refresh would not fit Vercel's function time limit. *22 Dec 2026:* with Fluid compute the limit is 300 seconds and a refresh takes about 80, so an admin can also start one from the Admin page's System tab; it runs after the response (`specs/2026-12-22-admin-system-page`, D2). |
| D3 | Plots are coloured by zone with the LPS app's own legend, copied at each sync | Confirmed 15 Dec. Users see the same colours as on APCRDA's app, and the colours follow APCRDA if they change them. |
| D4 | APCRDA features are on by default once a copy exists | Confirmed 15 Dec. `APCRDA_LOOKUP=false` still turns them off. |
| D5 | The old `apcrda_cache` and `apcrda_snapshots` tables are dropped | They hold copies of APCRDA's live answers and pictures, which the local copy and our own drawings replace. |
| D6 | Plots, roads, burial grounds and water bodies come from `ONLINEGISMAP`, the LPS app's own service | It is what APCRDA shows the public, it has the most plots (98,480 against 96,245 elsewhere), and it carries the LPS legend. |
| D7 | Drawn pictures and tiles are cached by browsers only, not the CDN | CDN servers can be outside India. Drawing is fast enough without them. |
| D9 | Wide views and low zooms draw the plots themselves, filled by zone without outlines, instead of block outlines | Found in the first browser check (16 Dec 2026). Block outlines were convex hulls of each block's plots. Blocks that are L-shaped or broken up by parks drew diagonal lines across streets, and overlapping blocks left white boxes. Drawing the plots is exact and still fast: a wide picture (15,000 plots) takes about 0.4 s and is stored; the slowest tile, at zoom 11, takes about 0.7 s, and only 46 tiles cover the copy at zooms 11–13, so the server keeps those in memory. It also lets the overlay start at zoom 11 instead of 14, which is where the search map opens. |
| D12 | A zone whose legend entry has neither a fill nor an outline is not drawn, and is left out of the map legend | Decided 17 Dec 2026 by the user. APCRDA made road reserves fully transparent with no outline that day. Our rule of outlining any zone without a fill (meant for zones missing from the legend) then drew brown edges along every street and doubled the size of wide pictures. Drawing nothing matches the LPS app. |
| D11 | The sync downloads and checks everything in memory, then writes the copy in one transaction | Revised 17 Dec 2026 at the user's suggestion. The first version wrote each page to staging tables as it arrived, then copied them over the live tables in a single statement. Downloading first keeps APCRDA's slow network calls out of any database work, removes the staging tables and their clean-up after a crash, and lets a dry run write nothing. The cost is holding the copy in memory and a longer write while the copy tables are locked; both are measured in T26. |
| D10 | The legend keeps each zone's fill pattern, not just its colour | Found comparing the overlay with the LPS app (16 Dec 2026). One of the 41 legend entries, `R1-Village planning zone` (807 parcels, the village settlements), uses `esriSFSBackwardDiagonal`: black diagonal lines with the map showing between them. Copying only its colour filled the villages solid black. |
| D8 | Parcels without a code, and repeats of a code, are kept for drawing only | Found at the first real sync (16 Dec 2026). 19,251 of 98,480 parcels have no code: their `plot_code` is a space or a description such as "Residential Vacant". They are road reserves (5,440), vacant plots (8,520), parks, reserve zones, schools and the like, and APCRDA's app draws them all. 49 records repeat one of 36 codes. They are separate parcels 75–530 m apart, mostly in government, park and reserve zones (block `8888`), so a lookup of such a code shows only its first parcel. |

## Open questions

1. ~~**Indian Entity:** is the business that runs PropSara an Indian Entity?~~ **Yes** (confirmed 15 Dec 2026).
2. **Hosting today:** which region is the current Neon project in? The owner is checking. `vercel.json` sets no region, so Vercel's default (Washington, D.C.) applies until T22 pins `bom1`. If Neon is outside Mumbai, it needs a new project in `aws-ap-south-1` and a data move.
3. ~~**CDN caching (D7):** keep tiles off the CDN?~~ **Keep them off** (confirmed 15 Dec 2026). D7 stands.
4. ~~**Self-certification:** who files it?~~ **The business owner will handle it** (T24).
