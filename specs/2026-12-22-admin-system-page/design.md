# Admin System page: design

**Requirements:** [requirements.md](requirements.md) · **Tasks:** [tasks.md](tasks.md)

## 1. Overview

```
Admin page: notices above the tabs ──"Open System"──▶ the System tab
  (only when needed; they read the same endpoints) │
                                              │
   GET  /api/admin/apcrda ◀───────────────────┤ the copy and stored pictures
   GET  /api/admin/apcrda/runs ◀──────────────┤ the history; every 5 s while a run is going
   POST /api/admin/apcrda/runs ───────────────┤──▶ startRun()  one transaction:
                                              │      advisory lock, mark stale runs stopped,
                                              │      refuse if one is running, insert the run row
                                              │    202 { id }  ◀── answered at once
                                              │    waitUntil(syncLps(db, { runId }))  ── carries on after the response
                                              │      download from APCRDA, check, one write transaction (unchanged)
                                              │      run row: ok / error / error_kind, finished_at
   GET  /api/admin/database/migrations ◀──────┤ applied, missing, unknown
   GET  /api/admin/database/schema-differences┘──▶ describeSchema() + compareSchemas() against schema.ts
```

`npm run lps:sync` also goes through `startRun()`, so the command line and the page never run together (R2.3).

## 2. Files

| File | Change |
| --- | --- |
| `api/migrations/<YYYYMMDD-HHMM>-lps-sync-runs.sql` | New (section 3). Start it with `npm run db:new -- lps-sync-runs`. |
| `api/src/lpsSync.ts` | `startRun()`, `SyncBusy`, error kinds, `runId` option. The command line uses `startRun()` (section 4). |
| `api/src/database.ts` | New: `databaseAdminRouter(db)`, the migrations state, and the error middleware for a database behind the code (section 5). |
| `api/src/app.ts` | Mount them at `/api/admin/apcrda` and `/api/admin/database`, before the admin router. `createApp`'s `deps` take an optional `background` and sync options, for tests. |
| `api/src/apcrda.ts` | `apcrdaAdminRouter(db, cfg, deps)` and the run history (section 5). `apcrdaStats()` is removed; `GET /api/admin/apcrda` replaces it (section 7). |
| `api/src/leads.ts` | `/admin/stats` goes back to the tab counts only (section 7). |
| `api/src/schemaDescribe.ts`, `api/src/schema.ts` | `schema.ts` also lists the migration names (section 6). |
| `api/src/config.ts` | `apcrdaGisRoot` from `APCRDA_GIS_ROOT`, which the command line reads directly today. |
| `api/package.json` | Add `@vercel/functions` (for `waitUntil`). Add the new test file to `test`. |
| `web/src/pages/AdminSystem.tsx` | New: the System tab (`SystemTab`, section 8) and the notices (`SystemNotices`, section 7). |
| `web/src/pages/Admin.tsx` | "System" as the last tab, showing `SystemTab`. Notices above the tabs replace `ApcrdaCopyStatus` (section 7); they hide while System is open, and "Open System" switches to it. |
| `web/src/styles.css` | A few rules for the sections and the phone layout of the history. |
| `README.md`, `CLAUDE.md`, `specs/2026-12-15-apcrda-local-copy/*` | Section 9. |

No change to `vercel.json`. Services run on Fluid compute, where functions get 300 seconds on every plan (Vercel docs, checked 22 Dec 2026).

## 3. Migration

```sql
-- How each run was started, and why one failed (spec 2026-12-22-admin-system-page, R2.6, D4).
ALTER TABLE lps_sync ADD COLUMN started_from TEXT NOT NULL DEFAULT 'command';
ALTER TABLE lps_sync ADD COLUMN started_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE lps_sync ADD COLUMN error_kind TEXT;
```

- **Only adds columns,** so it can ship in the same release as the code that uses it. The live version keeps inserting runs with only `source`.
- **Existing rows get `'command'`,** which is right: every run so far came from the command line.
- **No `CHECK` on `started_from`.** The code writes the values (`'command'`, `'admin'`, later `'schedule'`), so adding automatic runs needs no constraint change.
- **`error_kind`** is one of:
  - `unreachable`: APCRDA did not answer;
  - `layers`: the layers are not as expected;
  - `incomplete`: too few records were downloaded;
  - `smaller`: the only problem was R1.7's size check;
  - `stopped`: marked by `startRun()`;
  - `other`.

## 4. Runs (`api/src/lpsSync.ts`)

```ts
export const STALE_MINUTES = 10;
export class SyncBusy extends SyncError { constructor(readonly startedAt: Date) { … } }

/** Starts a run, or refuses while another is going (R2.3). Marks runs older than STALE_MINUTES as stopped (R2.5). */
export async function startRun(db: Db, who: { source: string; startedFrom: "command" | "admin"; startedBy?: number }): Promise<number>
```

`startRun()` is one transaction:
1. `SELECT pg_advisory_xact_lock(7262172002)`. This is the migration runner's key plus one. A transaction-level lock works through Neon's pooler (D3).
2. Mark stale runs: `UPDATE lps_sync SET finished_at = now(), error = 'Stopped before it finished.', error_kind = 'stopped' WHERE finished_at IS NULL AND started_at < now() - interval '10 minutes'`.
3. If a run is still unfinished, throw `SyncBusy` with its start time.
4. Insert the run row and return its id.

Changes to `syncLps()`:
- **`runId` option.** It takes the run's id instead of inserting its own row. Without one (the command line), it calls `startRun({ startedFrom: "command" })` itself. A dry run still records nothing.
- **Error kinds.** `SyncError` gets a `kind`. The catch block writes it to `error_kind`; any other error is `other`. The incomplete-download check raises `smaller` only when R1.7's size check is its only problem.
- **The command line:**
  - `force` stays the flag behind `--force`;
  - `main()` prints `SyncBusy` as "An update has been running since …" and exits 1.

## 5. The API (`api/src/apcrda.ts`, `api/src/database.ts`)

Resources, one per kind of thing, not one per screen (D8). Two routers, each starting with `requireAdmin` (R5.1), each in its resource's file (D9):
- `apcrdaAdminRouter(db, cfg, deps)` at `/api/admin/apcrda`. `deps.background` defaults to `waitUntil`; tests also pass sync options for the fake APCRDA (`allowedHosts`, no pauses);
- `databaseAdminRouter(db)` at `/api/admin/database`.

**`GET /api/admin/apcrda`**: the copy and its pictures.

```jsonc
{ "copy": { "copiedAt": "2026-12-22T04:44:00Z", "plots": 98479, "codes": 79179 },   // null with no copy
  "pictures": { "count": 438, "megabytes": 77.5 } }
```

It reads the copy without the copy cache (`currentCopy`), so a finished run shows at once whichever instance answers.

**`GET /api/admin/apcrda/runs?limit=10`**: runs, newest first. `limit` is 1 to 50 and defaults to 10 (R2.7).

```jsonc
[{ "id": 9, "startedAt": "…", "finishedAt": "…", "seconds": 131,
   "outcome": "updated",           // updated | failed | stopped | running; unfinished after 10 minutes reads as stopped (R2.5)
   "plots": 98479,                 // counts.plots, for updated runs; otherwise null
   "startedFrom": "admin", "startedBy": "Admin",   // the admin's name, or null
   "error": null }]                // the whole text; the page shows its first line
```

**`POST /api/admin/apcrda/runs`**, no body: starts a run.
- While the database is missing migrations: 409 with R2.11's text.
- `startRun({ source: root, startedFrom: "admin", startedBy: req.user.id })`. `SyncBusy` → 409 "An update has been running since 10:12 am." (R2.3)
- `background(syncLps(db, { root, runId, log }).catch(log the error).finally(() => forgetCopy(db)))`, then 202 `{ id }` (R2.2).
  - `root` is `checkRoot(cfg.apcrdaGisRoot ?? DEFAULT_ROOT)`, so a bad setting fails the request rather than leave a run behind.
  - **Outside Vercel,** `waitUntil` has nothing to attach to: it calls nothing and throws nothing (checked in `@vercel/functions` 4.0.7's source). The promise runs anyway in the long-lived local server.
  - **Tests** pass a `background` that collects the promise, so they can await the run.
- **Other instances** see the new copy when their copy cache expires (`COPY_CACHE_MS`). Tile and picture URLs carry the copy version, so nothing stale is served under a new URL.

**`GET /api/admin/database/migrations`**: `{ applied, latest: { name, appliedAt } | null, missing, unknown }` (R3.1).
- The expected list is `migrations` from `schema.ts` (section 6), and the applied list comes from `schema_migrations`.
- `missing` = expected minus applied; `unknown` = applied minus expected.
- It works before the first migration, when `schema_migrations` does not exist yet: then every expected migration is missing.

**`GET /api/admin/database/schema-differences`**: `{ differences: string[] }`, from `compareSchemas(schema, await describeSchema(db), "the database")` (R3.2). It reads only (R3.3).

**When migrations are missing,** an APCRDA query can hit a missing table or column (Postgres errors `42P01`, `42703`). The APCRDA endpoints answer 503 with R2.11's text instead of a bare 500.

## 6. Migration names in `schema.ts` (D6)

`generateSchemaText()` already builds a fresh embedded database from every migration. It also writes:

```ts
/** Every migration this version of the code includes, in order. */
export const migrations = ["20261217-0000-baseline", "20261217-0001-lps-copy", …] as const;
```

The existing test that fails when `schema.ts` is out of date then covers the list too.

## 7. Attention notices on the Admin page (R4)

- **`/api/admin/stats` goes back to the tab counts.** It loses `apcrdaPictures`, `apcrdaMegabytes` and `apcrdaCopy`, and `apcrdaStats()` is removed.
- **The Admin page builds its notices** from the System tab's endpoints, requested at the same time (R4.3):
  - `GET /api/admin/apcrda`;
  - `GET /api/admin/apcrda/runs?limit=1`;
  - `GET /api/admin/database/migrations`.

| Case | Text |
| --- | --- |
| No copy, no run going | "There is no APCRDA copy yet, so plot lookups, plot pictures and the map overlay are off." |
| The newest run failed or stopped | "The APCRDA copy did not update on 22 Dec, 10:12 am: <first line of the reason>." |
| Migrations missing | "The database is missing 1 migration this version needs." |

- A failed run followed by a successful one doesn't show, because only the newest run counts.
- If the APCRDA requests fail because migrations are missing, the migrations notice covers it.
- Each notice is an `.alert` line ending in a link "Open System".

## 8. The System tab (`web/src/pages/AdminSystem.tsx`)

```
Admin
(Pending) (Approved) (Rejected) (Enquiries) (Requirements) (WhatsApp alerts) (Users) [System]
┌───────────────────────────────────────────────────────────────────────────────────────────┐
│ APCRDA plots              Copied today, 10:14 am: 98,479 plots, 79,179 with a plot code.  │
│ Plot lookups, plot        438 plot pictures stored (77.5 MB).                             │
│ pictures and the map      [ Update from APCRDA ]                                          │
│ overlay use this copy…    Recent updates                                                  │
│                           22 Dec, 10:12 am  (Updated)  98,479 plots in 2 min 11 s  by Admin │
│                           21 Dec, 6:00 pm   (Failed)   ▸ Could not read … HTTP 503.  by Admin │
│                           17 Dec, 3:40 pm   (Updated)  98,479 plots in 1 min 8 s  from the command line │
├───────────────────────────────────────────────────────────────────────────────────────────┤
│ Database                  Up to date: 3 migrations applied, the latest on 22 Dec 2026 (…). │
│ Whether the database has  [ Check the tables ]                                            │
│ every change this version…                                                                │
└───────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Look:** nothing new. The sections are the Account page's settings rows (`.panel.settings`, `.srow`): the section's name and what it is for on the left, its state and action on the right. Outcomes use the listing status pills: Updated green, Failed red, Running yellow, Stopped plain. Errors use `.alert`. It is as wide as the other tabs' tables.
- **Running:** the sentence becomes R2.4's text, and the button shows "Updating…", disabled. While a run is going, the tab reloads `GET /api/admin/apcrda/runs` every 5 seconds; when it ends, it reloads the copy. It stops on unmount. If a check fails (a dropped connection), the last list stays and checking carries on.
- **A failure's reason:** the first line is a `<details>` summary, and the rest opens under it.
- **Errors from the buttons** (409, network) show as `.alert` under the button.
- **Wording of the copy's age:** "today", "yesterday", then "N days ago, 10 Dec 2026". Times use `en-IN`, as the Admin page does. Migration names drop `.sql`.
- **Phone (below 640 px, R1.3):** the settings rows stack (their existing rule), buttons go full width, and each run takes two lines: when and outcome, then what happened and who started it.

## 9. Documentation (R6)

- **README:**
  - deploy step 5 becomes "After the first deploy, sign in as admin, open Admin → System, and press Update from APCRDA";
  - the "Kept in India" notes are removed (D5).
- **`CLAUDE.md`:**
  - code is organised by resource too: a resource's admin routes live in its file, and no file is named after a screen (D9);
  - the APCRDA paragraph's "Nothing at request time contacts APCRDA" becomes R6.1's sentence;
  - the routers table: `apcrda.ts` also serves `/api/admin/apcrda`, and `database.ts` serves `/api/admin/database`;
  - remove the India rules: the cloud-session rule and "The data must stay in India" (D5).
- **APCRDA spec:**
  - R6.4 points here;
  - R9.1 and R9.5 are marked set aside by the user on 22 Dec 2026, with D5;
  - the sync can now be started from the Admin page's System tab as well as the command.
- **Specs index:** a row for this spec.

## 10. Testing (`api/src/apcrdaAdmin.test.ts`, `api/src/database.test.ts`, plus additions to `lpsSync.test.ts`)

The tests use the fake ArcGIS server and the sample copy that the sync tests already use.

| Criterion | Test |
| --- | --- |
| R5.1 | Signed out and signed in as a non-admin, all five endpoints are refused, and no run row is written. |
| R2.2, R2.6 | `POST /apcrda/runs` answers 202 before the sync finishes. Awaiting the collected promise, the copy is replaced and the run shows `admin` and the admin's id. |
| R2.3 | A second `POST` while a run is unfinished gets 409 with its start time. `syncLps()` without `runId` (the command line) throws `SyncBusy`. |
| R2.5 | A run unfinished for 11 minutes reads as `stopped` in `GET /apcrda/runs`. The next `POST` marks it stopped and starts. |
| R2.7 | 12 runs give the newest 10, in order, with outcome, plots, seconds and who started them; `limit=1` gives the newest. `GET /apcrda` gives the copy and pictures. |
| R2.11 | With a migration missing, `POST /apcrda/runs` gets 409 and starts nothing. With the run table's new columns missing, the APCRDA endpoints answer 503 with the text. |
| R2.8 | A much smaller copy is refused, recorded with `error_kind = 'smaller'`, and the current copy stays. |
| R2.9 | A failing run (the fake server returns errors) leaves the copy, and records `error_kind = 'unreachable'`. |
| R3.1 | Up to date; one name removed from `schema_migrations` shows as missing; an extra name shows as unknown; with no `schema_migrations`, all are missing. |
| R3.2, R3.3 | `schema-differences` returns no differences on the test database, and one after a column is added by hand. The `schema_migrations` count is unchanged. |
| R4 | `/admin/stats` has only the tab counts. The notices are checked on the page (T7). |
| D6 | `schema.ts` is up to date, including `migrations` (the existing test). |

On the Admin page, by hand with screenshots, wide and at phone width:
- no copy;
- a run in progress;
- an updated copy with history;
- a failure with its reason opened;
- the Database section up to date and missing one migration;
- the Admin page with and without notices, and "Open System" switching to the tab.

## 11. Rollout

1. **Merge to `main`.** The production build applies the new migration. Open System: the Database section says up to date with 3 migrations. That is also the first check that R3 works.
2. **Press Update from APCRDA on `www.propsara.com`,** not on a preview (risk 6). Record the outcome and how long it took (T9).
3. **If it fails with `unreachable`,** APCRDA may be refusing requests from Vercel's servers (risk 1). Nothing changed; decide then.
4. **Check the live features:** the map overlay appears, a plot lookup works, and a plot picture draws. This is also APCRDA task T23's check of resvg and the font on Vercel.

## 12. Risks

1. **APCRDA may refuse requests from Vercel's servers,** which are in Washington. The first update tells us, and changes nothing if it fails.
2. **Over 300 seconds.**
   - Locally the whole sync took 68 seconds, of which the write took 5.5 seconds.
   - From Washington, each of the 63 requests to APCRDA travels farther, and the write sends about 200 batches to Mumbai.
   - The write takes one JSON parameter per batch, so `BATCH` rose from 500 to 5,000 rows: about 20 round trips (T5).
   - Pro plans can raise the limit to 800 seconds.
3. **Memory.** Functions get 2 GB. The sync's JavaScript heap peaked at about 225 MB locally (T5).
4. **The write locks the copy tables until it commits,** so lookups, pictures and tiles wait during it: 5.5 seconds locally, longer from Washington. Acceptable for an occasional update.
5. **One instance serves other requests during a sync** (Fluid compute), so parsing APCRDA's pages takes CPU from them. Acceptable for an occasional update.
6. **Previews may use the production database.** Which database they use is still unknown. If they do, Update on a preview would replace production's copy using the preview's code. Update only on the live site.
7. **A command-line run with a long `--delay` can pass 10 minutes** and be marked stopped while it is still going, so a second run can start. Both write complete copies in transactions, and the later commit wins.
