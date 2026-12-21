# PropSara

Plot and property listing site. Multi-page React app (`web/`) backed by an Express + Postgres API (`api/`).

## Stack

- **web**: React, TypeScript, Vite, React Router, Leaflet (OpenStreetMap)
- **api**: Node, Express 5, TypeScript, Zod validation, JWT auth
- **database**: Postgres. Set `DATABASE_URL` to a Neon connection string. Without it the API uses embedded Postgres (PGlite) stored in `api/.data`, so no setup is needed for local development.

## Run locally

```
npm run install:all   # install api + web dependencies
npm install           # root (concurrently)
cp api/.env.example api/.env   # then edit secrets
npm run dev           # api on :4000, web on :5173
```

Open http://localhost:5173. The web dev server proxies `/api` to the API.
On startup the API applies any new database migrations to the local database (`api/.data/pglite`), adds 8 sample plots when there are none, and creates the admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

Other scripts: `npm test` (API tests), `npm run typecheck`, `npm run build` (web build in `web/dist`). Database changes are migration files in `api/migrations`: see "Database" in `CLAUDE.md`.

## Working on PropSara with Claude

Product managers make changes with Claude Code in the Claude desktop app. Claude builds each change on its own branch, shows it running, and sends it as a pull request; a developer reviews and merges it, and merging to `main` is what deploys it. `CLAUDE.md` tells Claude how to work with you.

**Setting up a computer (once):**

1. Install the Claude desktop app and sign in.
2. Install [git](https://git-scm.com/downloads), [Node.js 22](https://nodejs.org/) and [GitHub's `gh` tool](https://cli.github.com/). Then, in the Terminal app, run `gh auth login` and sign in to GitHub with the account that has access to `propsara/propsara`.
3. Get the code: in the Terminal app, run `gh repo clone propsara/propsara`.
4. In the desktop app's Code tab, set **Runs on** to **Local** and choose the `propsara` folder as the project folder. Leave the Worktree option off: Claude works on one change at a time in this folder.
5. Send Claude: "Set up this project on my computer and start the app."

**Making a change:** describe it in plain words. For anything bigger than a wording or colour change, Claude first replies with a short summary of what will change; say yes, or correct it. Claude builds it, writes a short record of the change in `specs/` (the history of what changed and why), shows you screenshots, and when you are happy asks to send it for review. You get a pull request link; the developer may leave comments, and you can ask Claude to deal with them. The change goes live once the developer merges it.

Some changes go to a developer instead, such as hosting, sign-in, new packages and the APCRDA copy; Claude will say so and can write the request up for them.

**Developers:** Claude assumes it is working with a product manager. Add this line to `CLAUDE.local.md` at the repository root (it is not committed) or to your `~/.claude/CLAUDE.md`:

```
On PropSara, I am a developer.
```

## Pages

| Route | Page |
| --- | --- |
| `/` | Home with quick search, latest plots, locations |
| `/search` | One-screen map and list search (type, location, facing, plus a filter menu). `/buy` still redirects here |
| `/plots/:id` | Plot detail, enquiry form, nearby plots, map |
| `/locations/:village` | Location page with stats and budget quick-picks |
| `/map` | Map search with filters and "search as I move" |
| `/plot-code` | Plot code lookup with area price context |
| `/tools` | Buyer tools: land unit converter (gajam, cents, guntas, acres), stamp duty estimate, loan EMI |
| `/saved` | Saved searches with WhatsApp alerts |
| `/requirement`, `/contact` | Buyer requirement and contact forms |
| `/login`, `/register` | Accounts |
| `/account`, `/post` | Signed-in: my account (listings, enquiries, profile) and post a property |
| `/admin` | Admin: approve or reject listings, view enquiries and requirements |

## API (all under `/api`)

Public: `GET /meta`, `GET /plots` (type, village, facing, minSize, maxSize, maxPrice, q, sort, page, limit, minLat/maxLat/minLng/maxLng), `GET /plots/:id`, `GET /plots/:id/nearby`, `GET /villages/:name`, `GET /plot-code/:code`, `POST /enquiries`, `POST /requirements`, `POST /auth/register`, `POST /auth/login`.

Photos: `GET /photos/:id`, `POST /plots/:id/photos` (raw JPEG/PNG/WebP body, max 8 per plot), `DELETE /plots/:id/photos/:photoId`. Photos are stored in the database; the browser shrinks them before upload.

Saved searches (signed in): `GET|POST /saved-searches`, `POST /saved-searches/:id/seen`, `DELETE /saved-searches/:id`.

Signed in: `GET /auth/me`, `POST|PUT|DELETE /plots`, `GET /my/plots`, `GET /my/enquiries`.

Admin: `PATCH /admin/plots/:id/verification`, `GET /admin/alerts`, `PATCH /admin/alerts/:id/sent`, `GET /admin/stats`, `GET /admin/plots?status=`, `PATCH /admin/plots/:id/status`, `GET /admin/enquiries`, `GET /admin/requirements`.

**Verification:** sellers declare an approval (CRDA, DTCP, RERA...) and which documents they hold. Buyers only see "Verified" for items an admin has ticked on the plot page. A seller edit clears approval and document verification.

**WhatsApp alerts:** when a plot is approved, a message is queued for every saved search it matches. Open the admin **WhatsApp alerts** tab to send each one in WhatsApp with the text prefilled. Fully automatic sending needs the WhatsApp Business API, which is not set up.

New listings from regular users start as `pending` and appear publicly only after an admin approves them. Editing a listing sends it back to review.

## APCRDA LPS records (our own copy)

Plot lookups, plan-view pictures and the map's LPS plot overlay all come from **PropSara's own copy** of APCRDA's public LPS layers, the ones behind APCRDA's [GIS @ Amaravati LPS app](https://gis.apcrda.org/APCRDA/apps/lps/). Visitors' requests never reach APCRDA, and the site keeps working when APCRDA's GIS is down. The design and its reasons are in [`specs/2026-12-15-apcrda-local-copy`](specs/2026-12-15-apcrda-local-copy/).

**Refreshing the copy.** Run the sync by hand whenever you want APCRDA's latest records (it takes a few minutes and about 55 requests):

```bash
cd api
npm run lps:sync -- --dry-run   # download and check everything, change nothing
npm run lps:sync                # replace the copy
```

- It reads `DATABASE_URL`, or the local embedded database when that is empty. **Stop the dev server first** when using the embedded one: only one process can open it.
- It checks APCRDA's layers before downloading. If a layer was renamed, lost a field or changed its legend, it stops and lists what the services have now, so the code can be updated.
- The copy is replaced in one transaction, and only when the download is complete: at least 99% of what APCRDA reports, and not much smaller than the current copy (`--force` accepts a big drop). Otherwise nothing changes. `--delay MS` sets the pause between requests (default 1000).
- Each run is recorded, and **Admin** shows the copy date, plot count and whether the last sync failed.

**What the site shows from it:**
- `GET /api/apcrda/:code`: village, plot number and category, township/sector/colony/block, earlier plot code, allotted extent, dimensions, the four neighbours, the boundary, **facing worked out from the road side**, **nearby allotments**, and burial grounds or water bodies within 1 km. `fetchedAt` is the copy date. `GET /api/apcrda/search?q=2974-11-C18` finds full codes from their last parts.
- **Pictures:** `GET /api/apcrda/:code/snapshot?zoom=near|medium|far` (about 140 m, 1.4 km and 5.8 km across) is drawn by our server from the copy, coloured by zone with the LPS app's legend, and stored until the next sync. Plot numbers appear only in the close view. Listings whose owner hides the plot code get only the wide view, by listing id.
- **Map overlay:** the maps' "APCRDA LPS plots" checkbox, ticked by default, shows `GET /api/apcrda/tiles/{z}/{x}/{y}.png` (zoom 11 to 19: plots filled by zone at 11 to 15, with outlines from 16) with a "Zones" legend. Tiles have no plot numbers or codes.
- `GET /api/apcrda/status` says whether this is on, with the copy date, tile URL and legend.

**Rules this follows:**
- **No personal data.** APCRDA's plot layer also holds Aadhaar numbers, names, mobile numbers, addresses and registration details. The sync asks only for a fixed list of other fields, so those never reach us.
- **Kept in India.** The data is finer than 1 m, so under the DST geospatial guidelines (2021) the copy must be stored and processed in India: the database in Neon `aws-ap-south-1` (Mumbai) and the API in Vercel `bom1`. Pictures and tiles are sent with `Cache-Control: private`, so the CDN does not keep copies elsewhere.
- **No bulk access.** Nothing lists or exports plots. Lookups, searches and first drawings of a picture share a limit of 300 an hour per visitor; tiles have their own limit of 3,000 per 10 minutes.
- **Credit.** Wherever APCRDA data is shown, the site says it comes from PropSara's copy of APCRDA's records, with the copy date and a link to the LPS app.
- The data is indicative. The site tells buyers to confirm with APCRDA and a local advocate.

**Settings.** `APCRDA_LOOKUP=false` turns all of this off; otherwise it is on whenever a copy exists. `APCRDA_GIS_ROOT` is used only by the sync and defaults to APCRDA's service root. With no copy, the site works normally and hides these features.

## Price transparency and comparing

- **Price check:** each plot's price per sq.yd is compared with the median of live listings in the same village and type (or the whole village if that group is small). It shows as "11% below average", "Near average" or "8% above average". It needs at least 5 comparable listings, otherwise nothing is shown. It is based on asking prices, not sale prices.
- **Price history:** every listing records its price when posted and whenever the price or size is edited. The plot page shows a chart and the list of changes.
- **Price drops:** a reduction in the last 30 days shows a "price drop" tag. When a live plot's price is cut, saved searches that match it get a WhatsApp alert in the admin queue (once per cut), separate from the "new plot" alert.
- **Compare:** tick *Compare* on up to 4 plots (kept in the browser) and open `/compare` for a side-by-side table that highlights the best value in each row and can hide identical rows. With APCRDA lookup on it also shows facing from the road side, road width and the nearest allotment.
- **Duplicate codes:** the same plot code cannot be listed twice (live or waiting for review). A rejected listing frees the code.
- **List this plot:** on the Plot Code page, a plot found in APCRDA records but not yet listed shows a **List this plot** button. It opens the Post form filled in from APCRDA with the cursor on the price, because a listing needs a price.

## Accounts: email and phone verification

- **Sign-up needs a mobile number.** It is cleaned up and stored as digits with country code (a bare 10-digit number is taken as +91).
- **Email:** a link is emailed (valid 24 hours, single use, only a hash is stored). Until the email **or** the WhatsApp number is verified, an account can browse and favourite, but cannot post listings, upload photos or save searches. **Either one is enough**, so email is optional for anyone who verified WhatsApp. Admins are exempt. Accounts that existed before this feature stay verified.
- **Phone, on WhatsApp:** on the Account page the user taps **Verify on WhatsApp**, which opens a chat to your business number with a one-time code. Sending it from their own number proves they control it. If you connect WhatsApp's webhook the number is marked verified automatically; otherwise the admin sees the request under **Admin > Users** and taps **Confirm** after seeing the message in the business inbox.
- Set `REQUIRE_PHONE_VERIFIED=true` to make a WhatsApp-verified phone mandatory for posting, whatever the email status (leave it off until WhatsApp verification works).

Settings (API): `APP_URL`, `MAIL_FROM` and either `RESEND_API_KEY` or `SMTP_URL` for email; `WHATSAPP_NUMBER` for phone verification; `WHATSAPP_VERIFY_TOKEN` and `WHATSAPP_APP_SECRET` for the automatic webhook at `/api/whatsapp/webhook`. See `api/.env.example`. In development, with no mail provider set, the verification link is printed in the API log. If email is not configured in production, new users cannot verify, so the admin can mark them verified under **Admin > Users**.

## Deploy to Vercel

One Vercel project with two services (see `vercel.json`), plus a Neon database. Both are served from one domain: `/api/*` goes to the Express service (`api/`) and everything else to the Vite app (`web/`), so no CORS or API URL setup is needed.

1. **Neon**: create a project at neon.tech **in the AWS Asia Pacific (Mumbai) region, `aws-ap-south-1`**, and copy the **pooled** connection string. The APCRDA copy must be stored in India (see above).
2. **Vercel**: import the repo as a single project (leave the root directory as the repo root). Vercel reads `vercel.json` and builds both services.
3. Add environment variables to the project:
   - `DATABASE_URL`: the Neon connection string
   - `JWT_SECRET`: a long random string (the API refuses to start in production without it)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`: the admin account, created/updated on each cold start
   - `APP_URL` (your site's address), `MAIL_FROM` and `RESEND_API_KEY` (or `SMTP_URL`): needed to send verification emails
   - `WHATSAPP_NUMBER`: your business WhatsApp number for phone verification (optionally `WHATSAPP_VERIFY_TOKEN` and `WHATSAPP_APP_SECRET`)
   - `VITE_WHATSAPP`, `VITE_PHONE`: your contact numbers (used at build time)
   - `SEED_SAMPLES=true` only if you want the sample listings in production (off by default)
4. Deploy from `main`. The API's build applies any new database migrations to Neon before the new version goes live, and fails the deploy if one fails (preview builds skip this). Deploy production only from `main`, never by promoting a preview.
5. After the first deploy, which creates the APCRDA tables, fill the copy from a machine in India: `cd api && DATABASE_URL=<Neon string> npm run lps:sync`. Until then those features stay hidden.
6. Check `https://<your-domain>/api/health` and that `/api/apcrda/status` shows the copy. The API's functions must run in `bom1` (Mumbai): check the `x-vercel-id` response header.

No service calls another service (the browser calls `/api` through the public rewrite), so there are no bindings. Rate limits are kept in memory per serverless instance, so they are a soft guard, not a strict one.

## Before going live

- Use a strong `JWT_SECRET` and a real `ADMIN_PASSWORD`.
- Set `VITE_WHATSAPP` and `VITE_PHONE`.
- Make sure no sample listings remain unless you want them.
