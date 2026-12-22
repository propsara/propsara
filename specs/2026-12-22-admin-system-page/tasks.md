# Admin System page: tasks

**Requirements:** [requirements.md](requirements.md) · **Design:** [design.md](design.md)

**Status:** Approved 22 Dec 2026, in progress. Stop for review after each phase.

## Phase 1: API

- [x] **T1 Migration and migration names.** The migration in design section 3 (`npm run db:new -- lps-sync-runs`). `schema.ts` also lists the migration names (section 6). Run `npm run db:schema`.
  *Covers R2.6, D4, D6. Done when:* the schema tests pass, and `schema.ts` has the new columns and `migrations`.
  *Done 22 Dec 2026:* `20261222-0739-lps-sync-runs.sql`. Names are recorded with `.sql`, so the page drops it when showing them. Three tests that listed the migrations by hand now read the list.
- [x] **T2 Runs.** `startRun()`, `SyncBusy`, error kinds and the `runId` option (section 4). The command line goes through `startRun()`.
  *Covers R2.3, R2.5, R2.8 (`smaller`), R2.9. Done when:* the run tests in section 10 pass, and the existing sync tests still do.
  *Done 22 Dec 2026:* four new sync tests; all 17 pass. The fake APCRDA moved from `lpsSync.test.ts` to `lpsTestArcgis.ts`, so the System tests can use it.
- [x] **T3 System API.** The two routers and five endpoints (section 5); `apcrdaGisRoot` in `config.ts`; `@vercel/functions`.
  - Read the installed `@vercel/functions` source to confirm `waitUntil` does nothing, and throws nothing, outside Vercel. If it throws, catch it there.
  *Covers R2.2, R2.7, R2.11, R3, R5.1–R5.3. Done when:* the tests in section 10 pass.
  *Done 22 Dec 2026:* `@vercel/functions` 4.0.7: outside Vercel `waitUntil` calls `getContext().waitUntil?.(promise)` on an empty context, so it does nothing and throws nothing. `system.test.ts`: 8 tests pass. The API suite: 97 pass.
  *Changed 22 Dec 2026, on review (D9):* the routers were first in `system.ts`. They moved to their resources' files: `apcrdaAdminRouter` and the run history to `apcrda.ts`, `databaseAdminRouter` and the migrations state to a new `database.ts`. `system.test.ts` became `apcrdaAdmin.test.ts` and `database.test.ts`; its admin-only test is split between them (99 tests).
- [x] **T4 Admin stats.** `/admin/stats` back to the tab counts; `apcrdaStats()` removed (section 7).
  *Covers R4.3. Done when:* the stats tests pass.
  *Done 22 Dec 2026:* the APCRDA admin test now reads `GET /admin/apcrda` and the runs. Until T7, the Admin page in the browser still expects the old fields and fails to show.
- [x] **T5 Time and memory.** Run a real sync against a throwaway local database and record its peak memory (`process.memoryUsage().rss`, sampled) and the write's time. Set `BATCH` from the result (risk 2).
  *Covers R5.4, risks 2–3. Done when:* the numbers are recorded here.
  *Done 22 Dec 2026,* two real syncs into throwaway local databases, 63 requests each (APCRDA now has 98,570 plot records):
  - `BATCH` 500: 73 s in all, the write 9.5 s; JavaScript heap peak 225 MB.
  - `BATCH` 5,000: 80 s in all, the write 12.7 s; heap peak 221 MB.
  - The process's resident size (450 to 980 MB) is almost all the embedded database, which Vercel does not run, so the heap is the figure to compare with Vercel's 2 GB.
  - Chose 5,000: the same memory, and about 20 round trips to the database instead of about 200. From Washington to Mumbai each round trip costs a few hundred milliseconds, more than the 3 s it adds locally. How long it takes in production is recorded in T9.

## Phase 2: Pages

- [x] **T6 System tab.** `AdminSystem.tsx`, styles (section 8).
  *Covers R1, R2.1, R2.4, R2.7, R2.10, R3. Done when:* the screenshots in section 10 are taken and checked, wide and at phone width.
  - Done 22 Dec 2026. Screenshots taken and checked, wide (1,440 px) and at phone width (390 px): no copy, running, history, a failure opened, missing a migration, tables checked. Section 8 now describes the page as built.
  - Pressed "Update from APCRDA" on the local site: the running text and the disabled button showed at once; a second start was refused with "An update has been running since 2:22 pm."; the page checked about every 5 seconds; the run finished in 1 min 2 s (98,569 plots, 79,262 with a plot code) and is recorded "by Admin". The update clears the stored pictures, which were drawn from the old copy; they are drawn again as plots are viewed.
  - From the review of the page: a failed check (a dropped connection) no longer hides the history or stops the checking, and the button no longer flashes back to "Update from APCRDA" between the press and the first check.
- [x] **T7 Admin page.** The System tab, and notices instead of the copy line, built from the three endpoints (section 7).
  *Covers R1.1, R4. Done when:* the screenshots with and without notices are checked.
  - Done 22 Dec 2026. Screenshots checked, wide and at phone width, with no notices and with all three. On review the user asked for System among the tabs, then for it to follow the other tabs (D1): it is now the last tab and shows its sections in place, with no separate page or address. Checked: clicking System, and "Open System" in a notice, both select the tab and hide the notices, at both widths. The old copy line, which broke the Admin page once `/admin/stats` stopped sending it, is gone.

## Phase 3: Documentation

- [x] **T8 Documents.** README, `CLAUDE.md` and the APCRDA spec (section 9).
  *Covers R6, D5.*
  - Done 22 Dec 2026. README: refreshing the copy and deploy step 5 point to Admin → System; the "Kept in India" rule and the Mumbai requirements are gone. `CLAUDE.md`: only the sync contacts APCRDA (the command or the System tab); the admin routers in the routers table (by resource since D9); how runs work under `lpsSync.ts`; the India rules removed. APCRDA spec: R1.1, R6.4 and D2 point here; R9.1, R9.5 and T22 set aside (D5); design section 15's production steps and T23 point to section 11 and T9 here.

## Phase 4: Production (needs the user)

- [ ] **T9 First update from the site.** Follow design section 11.
  - Record whether the Database section shows 3 migrations, the update's outcome, how long it took, and whether the map overlay, a lookup and a picture work.
  *Covers R3.1 and R5.4 in production, and APCRDA T23's Vercel check.*
- [ ] **T10 Close.** Every criterion has a passing test or a recorded check. Status: Done.
