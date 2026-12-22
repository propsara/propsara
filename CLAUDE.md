# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

PropSara is a listing site for LPS plots in Amaravati (Andhra Pradesh). `web/` is a React + Vite single-page app; `api/` is an Express 5 + Postgres API. Both deploy as one Vercel project with two services (`vercel.json`): `/api/*` goes to `api`, everything else to `web`. `android/` only holds a guide for the Trusted Web Activity shell.

## Who you are working with

Assume you are working with a **product manager (PM)**, not a developer, and follow "Working with a product manager". Use "Working with a developer" only when the person's own `CLAUDE.local.md` (in this folder, never committed) or `~/.claude/CLAUDE.md` contains this line:

```
On PropSara, I am a developer.
```

Claude Code cannot tell who is at the keyboard, so that line is the only signal. If someone says in the chat that they are a developer, tell them to add the line, and switch once it is there. The rules for everyone apply either way.

## Rules for everyone

- **Never commit to `main` or push to it.** Every change is made on its own branch and reaches `main` through a pull request that a developer reviews and merges. GitHub enforces this.
- **Never ask for, use or store the production database address.** Production applies migrations itself when Vercel builds `main`.
- **Before anything leaves this computer** (a push, a pull request, an issue, a comment), say in plain words what will be sent, and wait for a yes.
- **Follow the APCRDA constraints below.**

## Working with a product manager

The PM decides what users see and do. You make the technical decisions, and a developer reviews them in the pull request.

- **Talk plainly.** No code, file names or technical terms unless the PM asks. Ask only about the product; put any technical question you cannot settle in the pull request for the developer.
- **Developer work.** If a request needs any of the following, say so in plain words and offer to write it up as a GitHub issue for the developer. You may offer to build the parts that are not developer work.
  - deployment or hosting: `vercel.json`, build steps, Vercel or Neon settings, new environment settings or secrets;
  - new or upgraded packages;
  - sign-in, accounts, permissions or rate limits (`auth.ts`, `http.ts`, `shield.ts`);
  - the APCRDA copy: the sync, the drawings, the field allow-list;
  - the migration runner or the schema tools;
  - a database change that removes, renames or retypes anything, or changes or deletes existing data;
  - anything else big or risky enough that a developer should design it.
- **Steps for a change:**
  1. **Brief.** Reply with a short brief: what users will see and do, what will not change, and any product questions. Wait for a yes. Small changes skip this: wording, translations, colours, spacing on one page.
  2. **Branch.** If the folder has uncommitted work, ask whether to keep it first (commit it on its own branch). Then `git fetch origin` and `git switch -c pm/<short-name> origin/main`.
  3. **Build**, following the rest of this file, and write the change's spec in `specs/YYYY-MM-DD-short-name/` as its record, following "Changes made by product managers" in `specs/README.md`. Every change gets one, small ones included: nobody approves it, but it is the history of what changed and why. Add Telugu for any new or changed English text.
  4. **Check.** `npm test` and `npm run typecheck` must pass. Run the app, open the changed pages, and show the PM screenshots.
  5. **Send for review** when the PM is happy: ask first, then commit, `git push -u origin HEAD`, and `gh pr create` with a body using the sections of `.github/pull_request_template.md`. Give the PM the link. If you cannot make the checks pass, say so plainly and open it with `--draft`, describing the problem for the developer.
  6. **Review comments.** When asked, read them (`gh pr view --comments`), make the changes, update the spec if the plan changed, explain them plainly, and push after a yes.
  7. **Keep the branch up to date** with `git fetch origin && git merge origin/main`. Never rebase or force-push a branch that has been pushed. A conflict in the specs index is two new rows: keep both. Describe a conflict you cannot resolve safely in the pull request.
- **One change at a time in this folder.** To go back to an earlier change, commit or set aside the current one, then switch to that branch.
- **The local database.** `npm run dev` applies new migrations to it. A note about "migrations from another branch" after switching branches is normal. Never edit a migration that has already run on it; add another one. If the app will not start because of the local database, do not delete or repair it yourself: tell the PM plainly that a developer needs to fix it, and what to send them (the message).
- **First session on a new computer:** run `npm run install:all && npm install`, check `gh auth status` (if it is not signed in, ask the PM to run `gh auth login` in the Terminal app), and start the app.
- **The APCRDA copy** is not needed for most changes. Offer `npm run lps:sync` (about a minute; the local database grows to about 600 MB) only when a change involves the map overlay or plot lookups. Stop the app first, or press Update from APCRDA on the Admin page's System tab while it runs.

## Working with a developer

- **Features and system changes start as a spec** in `specs/YYYY-MM-DD-short-name/` (`requirements.md`, `design.md`, `tasks.md`; see `specs/README.md`). Build only after the developer approves it. Process, guidance and documentation changes need no spec: discuss them, then build.
- **When plans change,** update the spec before the code.
- **Tests name the acceptance criteria they check,** for example `test("R3.4 unknown code is a 404")`.
- **Commit and push only when asked.**

## Commands

From the repository root:

```bash
npm run install:all && npm install   # api, web and root dependencies
npm run dev                          # API on :4000 (tsx watch) + Vite on :5173, which proxies /api
npm test                             # API tests (the web app has none)
npm run typecheck                    # tsc for api and web
npm run build                        # web build into web/dist
```

In `api/`:

```bash
npx tsx --test src/lpsSync.test.ts                              # one test file
npx tsx --test --test-name-pattern="R1.9" src/lpsSync.test.ts   # tests whose name matches
npm run db:new -- <short-name>      # start a migration in api/migrations
npm run db:schema                   # rewrite api/src/schema.ts after changing migrations
npm run db:migrate [-- --dry-run]   # apply pending migrations to the local database (npm run dev does this too)
npm run lps:sync -- --dry-run                                   # refresh the APCRDA copy (see below); --force, --delay MS
npx tsx src/importPlots.ts --file plots.json --owner <id> --status approved [--apply]   # bulk import, dry run without --apply
```

The `test` script lists test files explicitly: add a new `*.test.ts` to it in `api/package.json`. GitHub runs `npm test` and `npm run typecheck` on every pull request (`.github/workflows/checks.yml`).

## Database

- **Two backends behind one `Db` wrapper** (`api/src/db.ts`): `pg` against `DATABASE_URL` (Neon), or embedded PGlite in `api/.data/pglite` when it is empty. Tests use in-memory PGlite (`openDb(undefined, undefined)`).
- **PGlite allows one process at a time.** Stop `npm run dev` before running the sync or the importer against the local database.
- **Transactions:** use `db.transaction(async (tx) => ...)`. Never send `BEGIN`/`COMMIT` through `db.query`: the pool can run them on different connections.
- **Schema changes are migration files** in `api/migrations/`, applied once each in name order and recorded in `schema_migrations` (spec `specs/2026-12-17-schema-migrations`, runner in `api/src/migrations.ts`):
  - Start one with `npm run db:new -- <short-name>` and write the SQL in it. Never change or delete a migration that production has applied (anything merged to `main` and deployed); add a new one.
  - In the same release as the code that uses it, only add: tables, columns that allow nulls or have a default, indexes, backfills the old code tolerates. Removing or renaming takes two releases: first ship code that no longer uses it, then drop it in a later migration.
  - Each run is one transaction: no `CREATE INDEX CONCURRENTLY` or `VACUUM`, and `SET LOCAL`, never `SET`. SQL only; never read rows out to change them.
  - Then run `npm run db:schema` and commit `api/src/schema.ts`. That file is the readable current schema: read it for the current tables, never edit it by hand. A test fails when it is out of date.
  - **Where they run:** `npm test` builds a fresh database from every migration; `npm run dev`, the sync and the importer apply new ones to the local database. With `DATABASE_URL` set, the sync and the importer refuse while any are pending. The production Vercel build applies them (`vercel-build`) and prints any difference between production and `schema.ts`. Previews and the deployed API's start-up never change the schema. Deploy production only from `main`, never by promoting a preview.
- `seed()` creates or updates the admin account from `ADMIN_EMAIL`/`ADMIN_PASSWORD` on every start, and adds sample plots when there are none: by default in development only, and `SEED_SAMPLES=true|false` overrides that.

## API architecture

- **Entry:** `src/index.ts` is the Vercel entry. It boots on the first request through `bootstrap.ts` (open the database, migrate it if it is the local embedded one, seed), then hands requests to `createApp()` in `app.ts`. Locally it also listens on `PORT`.
- **Middleware order in `app.ts` matters:**
  1. helmet and CORS;
  2. the WhatsApp webhook, which needs the raw body, so it comes before the JSON parser;
  3. the JSON parser;
  4. a noindex header;
  5. `botGuard` and the general rate limit (`shield.ts`);
  6. the JWT parser;
  7. the routers.
- **Auth:** the JWT parser only reads a Bearer token if one is sent. Each route enforces access itself with `requireAuth`, `requireAdmin` or `requireVerified` from `http.ts`.
- **Errors:** throw `HttpError(status, message)`. Zod parse errors become 400 in `errorHandler`.
- **Endpoints are resources, not screens.** Each endpoint returns one kind of thing (`/api/admin/apcrda/runs`, `/api/admin/database/migrations`), and a page combines the ones it needs. Start an action by creating a resource (`POST /api/admin/apcrda/runs`), not with an endpoint named after the action. Don't shape a response around one page's layout. `/api/admin/stats` (the Admin page's tab counts) is an older exception, not a model.
- **Code is organised by resource too.** A resource's routes, its admin routes included, live in that resource's file (`alertsAdminRouter` in `alerts.ts`, `apcrdaAdminRouter` in `apcrda.ts`), and its tests follow it. Don't name a file after a screen: the Admin page's System tab is served by `apcrda.ts` and `database.ts`, not a `system.ts`.
- **`botGuard` rejects curl and other non-browser user agents** when rate limiting is on. Send a browser `User-Agent` when calling the local API by hand.
- **Routers:**

| File | Handles |
| --- | --- |
| `plots.ts` | listings, search, photos, `/meta`, `/plot-code` |
| `leads.ts` | enquiries, buyer requirements, and the admin router at `/api/admin` |
| `alerts.ts` | saved searches and the WhatsApp alert queue, which admins send by hand |
| `auth.ts` | accounts, email verification |
| `push.ts` | web push |
| `whatsapp.ts` | WhatsApp phone verification webhook |
| `apcrda.ts` | APCRDA lookups, pictures, tiles, and the admin router at `/api/admin/apcrda` (the copy and its update runs) |
| `database.ts` | the admin router at `/api/admin/database`: migrations applied or missing, table differences |

- **Shared logic:** `filters.ts` (search filter parsing and SQL), `pricing.ts` (price check against the village median, price history).
- **Settings:** all environment settings are read in `config.ts`; `api/.env.example` lists them. Production refuses to start without `DATABASE_URL` or `JWT_SECRET`; in development a missing `JWT_SECRET` gets a random one, so sign-ins reset on restart.

## APCRDA LPS copy

Spec: `specs/2026-12-15-apcrda-local-copy`. Lookups, plan pictures and the map overlay come from PropSara's own copy of APCRDA's public LPS layers. Only the sync contacts APCRDA: the command, or an admin's update on the Admin page's System tab.

- **`lpsSync.ts`** (`npm run lps:sync`):
  - checks APCRDA's ArcGIS layers against `LAYERS`;
  - downloads everything into memory and checks it is complete;
  - writes `lps_plots`, `lps_features` and the run record in one transaction.
  - Each run is a row in `lps_sync`, started by `startRun()`: one at a time, whether from the command or the System tab (an advisory lock and the unfinished row); a run unfinished after 10 minutes counts as stopped. The System tab's update answers at once and carries on with `waitUntil`, within the function's 300 seconds (spec `specs/2026-12-22-admin-system-page`).
  - The field allow-list in `LAYERS` is the privacy control. APCRDA's plot layer also holds Aadhaar numbers, names, mobile numbers, addresses and registration details; never request, store or log them.
- **`lpsRender.ts`** draws pictures and map tiles as SVG, coloured by the LPS legend copied at sync, then renders them with resvg and the bundled Noto Sans. Bump `RENDER_VERSION` whenever the drawing changes: it is part of tile URLs and stored-picture keys.
- **`apcrda.ts`** serves the routes. Pictures are stored per copy in `lps_pictures`. Tiles carry no plot numbers or codes.
- **`lpsStore.ts`** has the Web Mercator helpers and legend types; the tables are in `api/migrations/20261217-0001-lps-copy.sql`.
- **Tests** run against a fake ArcGIS server and the sample copy in `lpsTestCopy.ts`.
- **Constraints:**
  - No per-plot details on the map overlay.
  - No endpoint that lists or exports plots in bulk.
  - Credit APCRDA, with the copy date, wherever the data is shown.

## Web architecture

- **Routes** are in `App.tsx`, pages in `pages/`.
- **API client:** `api.ts` wraps fetch and keeps the JWT in localStorage (`sp_token`). `useApcrdaStatus()` shares one `/api/apcrda/status` request across components.
- **Translations:** English and Telugu. Wrap UI text in `<T>...</T>` or `useT().t(...)`. Translations live in `i18n.tsx`, keyed by the English text.
- **Filter values** (plot types, facings) are defined twice, in `api/src/filters.ts` and `web/src/types.ts`; keep them in sync.
- **Maps:** `components/MapView.tsx` uses Leaflet with OpenStreetMap tiles and the "APCRDA LPS plots" overlay, which is on by default.
- **Styles:** plain CSS in `styles.css`, with design tokens in `:root` at the top.
- **Vite** watches files by polling, because the repository may live on a Windows drive under WSL.
