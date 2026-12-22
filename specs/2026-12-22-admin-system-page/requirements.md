# Admin System page: requirements

**Status:** Approved 22 Dec 2026, in progress
**Date:** 22 Dec 2026
**Design:** [design.md](design.md) · **Tasks:** [tasks.md](tasks.md)

## Context

- **Production has no APCRDA copy.** The copy is filled and refreshed by `npm run lps:sync`, which needs the production database address. The developer does not have it (22 Dec 2026), and business users never will. So `/api/apcrda/status` says `"enabled": false`, and plot lookups, plot pictures and the map overlay are off on the live site.
- **Nobody could tell that production had not migrated.** The first production deploy put the new code live without applying its migrations (migrations spec, T6). The build log would have shown it, but the developer cannot see Vercel's logs. The only sign was a 500 from `/api/apcrda/status`.
- **More upkeep jobs are coming,** and they have the same problem:
  - an automatic APCRDA update;
  - listing pictures: storage used, and redrawing them all;
  - importing listings from a spreadsheet;
  - a check of which services are set up (email, WhatsApp, push).
- **The Admin page is for daily work.** Its tabs are queues of listings and people, with counts. Upkeep jobs are occasional and affect the whole site.

## Goals

- An admin updates the APCRDA copy from the site, without the database address.
- An admin can see whether the database has every migration this version of the code needs, and whether its tables match the code.
- One place for site upkeep, which later jobs join as new sections.
- The Admin page mentions upkeep only when something needs attention.

## Non-goals

- Automatic (scheduled) APCRDA updates. The run record is ready for them (R2.6).
- The later sections: listing pictures, imports, the settings check.
- Running migrations from the page. Production migrates only when `main` is built (migrations spec, D2).
- Telugu. The admin pages are English only, like the Admin page today.
- Hosting in India (D5).
- Accepting a much smaller copy from the page (R2.8). For now it is an error.

## Requirements

### R1 The System tab

- **R1.1** The Admin page shall have a System tab, the last of its tabs. It works like the others: it shows its sections in place, and has no address of its own. Anyone else gets what the Admin page gives them today.
- **R1.2** The tab shall be made of sections. Each has its current state in a sentence, at most one main action, and its recent history where it has one. The first release has two: "APCRDA plots" and "Database".
- **R1.3** On a phone, sections stack, an action goes full width under its sentence, and each history entry takes two lines.

### R2 APCRDA plots

- **R2.1** The section shall lead with the copy's age ("Copied today, 10:14 am", "Copied 12 days ago, 10 Dec 2026"). Then: how many plots it has, how many with a plot code, and that plot lookups, plot pictures and the map overlay use it. With no copy, it says there is none and that those features are off.
- **R2.2** An "Update from APCRDA" button shall start the same sync as `npm run lps:sync`, against the site's own database:
  - the same layers, field allow-list and checks;
  - download everything first, then replace the copy in one transaction (APCRDA spec D11).
  - The request answers at once and the sync carries on on the server. Leaving the page does not stop it.
- **R2.3** Only one sync shall run at a time, however it was started, including `npm run lps:sync` against the same database. A second start is refused with "An update has been running since 10:12 am."
- **R2.4** While a sync runs:
  - the section says "Updating from APCRDA, started 10:12 am. This takes a few minutes. You can leave this page.";
  - the button is disabled;
  - the page checks every 5 seconds until the sync finishes, then shows the result.
- **R2.5** A run still unfinished 10 minutes after it started shall be shown as "Stopped before it finished". It does not block a new run. Starting a new run records it as stopped.
- **R2.6** Each run shall record how it was started: by an admin (which one) or from the command line. Automatic runs will add a third value later.
- **R2.7** History: the last 10 runs, newest first. For each: when it started, the outcome (Updated, Failed, Stopped or Running), the plots in the new copy, how long it took, and who or what started it. A failure shows the first line of its reason, and the whole reason when opened.
- **R2.8** A new copy much smaller than the current one shall be refused with its reason, like any other failure (APCRDA spec, R1.7), and recorded as such (`error_kind = 'smaller'`). Accepting a smaller copy from the page is left for later (the user, 22 Dec 2026).
- **R2.9** A failed or stopped run shall leave the current copy in use, as the sync already does (APCRDA spec, R1.6).
- **R2.10** The section shall show how many plot pictures are stored and their size. That is APCRDA spec R6.4, which moves here from the Admin page.
- **R2.11** An update shall be refused while the database is missing migrations this version needs, as `npm run lps:sync` is (migrations spec, R3.5): "The database is missing migrations this version needs. They are applied when main is deployed."

### R3 Database

- **R3.1** The section shall say whether the database has every migration this version of the code includes:
  - up to date: "Up to date: 2 migrations applied, the latest on 22 Dec 2026 (20261217-0001-lps-copy).";
  - behind: "Missing 1 migration this version needs: <names>. Migrations are applied when main is deployed. If this does not clear after a deploy, the deploy did not migrate."
  - Migrations recorded in the database that the code does not know (from a newer version) are listed as a note.
- **R3.2** A "Check the tables" button shall compare the database's tables with `schema.ts`, as the production build does, and list the differences, or say "The tables match the code." It runs only on request, because it makes about three queries per table.
- **R3.3** Nothing in this section shall change the database.

### R4 The Admin page

- **R4.1** The line about the APCRDA copy above the tabs shall be replaced by notices that appear only when something needs attention. There is one line per problem, each ending "Open System":
  - there is no APCRDA copy;
  - the last APCRDA run failed or stopped (its date and the first line of the reason);
  - migrations are missing (R3.1).
- **R4.2** Nothing shall show when all is well, or while an update is running.
- **R4.3** The check shall add at most three small requests to each Admin page load, made at the same time, and no table comparison.

### R5 Safety

- **R5.1** Every endpoint behind the System tab shall require an admin. Others get 401 or 403, and no sync starts.
- **R5.2** The sync requests and stores only its allow-listed fields (APCRDA spec, R2). Run records and error texts contain no personal fields.
- **R5.3** Run history and error texts shall be shown to admins only.
- **R5.4** A sync shall finish within Vercel's function limit. That is 300 seconds for services, which run on Fluid compute, on every plan. The first production run records how long it took (T9).

### R6 Documentation

- **R6.1** The README's step for the first copy, and `CLAUDE.md`'s APCRDA notes, shall point to the Admin page's System tab.
  - "Nothing at request time contacts APCRDA" becomes "Only the sync contacts APCRDA: the command, or an admin's update on the Admin page's System tab."
- **R6.2** The APCRDA spec shall record that R6.4 moved here and that R9.1 is set aside (D5).

## Decisions

| ID | Decision | Why |
| --- | --- | --- |
| D1 | A System tab on the Admin page, not a line above the tabs or a separate page | Planned first as a separate page at `/admin/system` (the user, 22 Dec 2026: think of the future cases too; the tabs are daily queues, upkeep jobs are occasional and more are coming). Changed on review the same day, once its link sat among the tabs (the user: it should follow the other tabs). The sections can grow inside the tab as they would on a page, and "Open System" in a notice switches to it. |
| D2 | The sync runs in the API function after the response (`waitUntil` from `@vercel/functions`), and the page polls | Leaving the page must not stop it. A request kept open is cut off when the browser goes away or the phone sleeps. Work under `waitUntil` shares the function's limit (Vercel docs, checked 22 Dec 2026). |
| D3 | The run row in `lps_sync` is the lock and the "running" state. A transaction-level advisory lock guards starting a run. | Neon's pooler runs in transaction mode, so a session lock is not reliable. The row is already written, it survives the function, and the command line can use the same rule. |
| D4 | Record how each run started (`started_from`, `started_by`) and why one failed (`error_kind`) now | Automatic updates later only add a value. Accepting a smaller copy later (R2.8) needs to know why the last run failed without reading its text. |
| D5 | Hosting in India is set aside | The user, 22 Dec 2026. The sync runs wherever the API runs: Vercel `iad1` (Washington) today. |
| D6 | The Database section takes the code's migrations from `schema.ts`, which `npm run db:schema` writes | The function bundle has no `api/migrations` folder. `schema.ts` is already generated from it, and a test fails when it is out of date. |
| D7 | The table comparison runs only on request | About 40 queries from Washington to the database in Mumbai take several seconds. |
| D8 | Endpoints are resources, one per kind of thing, not one per screen. Starting an update creates a run (`POST /api/admin/apcrda/runs`). | The user, 22 Dec 2026, now the rule in `CLAUDE.md`. The sections are independent and more are coming; polling asks only for the runs; the Admin page's notices read the same endpoints as the System tab. |
| D9 | The code is organised by resource too: the APCRDA admin router in `apcrda.ts`, the database's in a new `database.ts`, and their tests to match. No `system.ts`. | The user, 22 Dec 2026, on review: the first build put both routers in `system.ts`, a file named after the screen. Now also a note in `CLAUDE.md`. `alerts.ts` already did this with `alertsAdminRouter`. |

## Open questions

1. ~~**Accepting a smaller copy (R2.8):** include it in the first release?~~ **No** (the user, 22 Dec 2026). For now a much smaller copy is an error; it will be handled later.
