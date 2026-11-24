# SaraProps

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
On startup the API creates the tables, seeds 8 sample plots, and creates the admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

Other scripts: `npm test` (API tests), `npm run typecheck`, `npm run build` (web build in `web/dist`).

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
| `/saved` | Saved plots and saved searches with WhatsApp alerts |
| `/requirement`, `/contact` | Buyer requirement and contact forms |
| `/login`, `/register` | Accounts |
| `/favorites`, `/post`, `/my-listings` | Signed-in: favorites, post and manage listings |
| `/admin` | Admin: approve or reject listings, view enquiries and requirements |

## API (all under `/api`)

Public: `GET /meta`, `GET /plots` (type, village, facing, minSize, maxSize, maxPrice, q, sort, page, limit, minLat/maxLat/minLng/maxLng), `GET /plots/:id`, `GET /plots/:id/nearby`, `GET /villages/:name`, `GET /plot-code/:code`, `POST /enquiries`, `POST /requirements`, `POST /auth/register`, `POST /auth/login`.

Photos: `GET /photos/:id`, `POST /plots/:id/photos` (raw JPEG/PNG/WebP body, max 8 per plot), `DELETE /plots/:id/photos/:photoId`. Photos are stored in the database; the browser shrinks them before upload.

Saved searches (signed in): `GET|POST /saved-searches`, `POST /saved-searches/:id/seen`, `DELETE /saved-searches/:id`.

Signed in: `GET /auth/me`, `POST|PUT|DELETE /plots`, `GET /my/plots`, `GET /favorites`, `GET /favorites/ids`, `PUT|DELETE /favorites/:id`.

Admin: `PATCH /admin/plots/:id/verification`, `GET /admin/alerts`, `PATCH /admin/alerts/:id/sent`, `GET /admin/stats`, `GET /admin/plots?status=`, `PATCH /admin/plots/:id/status`, `GET /admin/enquiries`, `GET /admin/requirements`.

**Verification:** sellers declare an approval (CRDA, DTCP, RERA...) and which documents they hold. Buyers only see "Verified" for items an admin has ticked on the plot page. A seller edit clears approval and document verification.

**WhatsApp alerts:** when a plot is approved, a message is queued for every saved search it matches. Open the admin **WhatsApp alerts** tab to send each one in WhatsApp with the text prefilled. Fully automatic sending needs the WhatsApp Business API, which is not set up.

New listings from regular users start as `pending` and appear publicly only after an admin approves them. Editing a listing sends it back to review.

## APCRDA plot-code lookup

`GET /api/apcrda/:code` reads one plot from APCRDA's public GIS map service (`gis.apcrda.org`) and returns the village, plot number and category, township/sector/colony/block, allotted extent (sq.yd), dimensions, the four neighbours, and the boundary. The Plot Code page shows it with the boundary on a map, and the Post property form can fill itself from it.

- **Off by default.** Set `APCRDA_LOOKUP=true` to enable it. `APCRDA_BASE` overrides the service URL.
- **No personal data.** The service also holds farmer names and registration codes. The API requests an explicit list of non-personal fields only, and never stores or returns those.
- **Gentle on their server:** single-plot lookups on demand only, results cached for 24 hours in the database, and 40 lookups per hour per visitor.
- **What it returns:** village, plot number and category, township/sector/colony/block, earlier plot code, allotted extent, dimensions, the four neighbours, the boundary, **facing worked out from the road side**, **nearby allotments** with distances (from APCRDA's allocated-lands layer), and burial grounds or water bodies within 1 km where APCRDA records them.
- **Snapshot:** `GET /api/apcrda/:code/snapshot` returns APCRDA's own plan view of the area (all plots with their codes, roads, allotted lands) as a PNG, cached for 7 days. The site draws the plot's outline on top and can download the result.
- **Zoom levels:** `?zoom=near|medium|far` (about 140 m, 1.4 km and 5.8 km across). Listing cards use the **medium** picture as their thumbnail when the plot has an APCRDA code, falling back to the seller's photo and then generated artwork. Thumbnails use a small outline-only request, unknown codes are remembered for a day, and only requests that actually call APCRDA count towards the rate limit.
- **Not available:** zoning and survey parcels exist as layers, but they only cover the older village areas, not LPS layouts.
- The data is indicative. The site tells buyers to confirm with APCRDA and a local advocate.
- Make sure you are allowed to use the service this way before you enable it in production.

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

1. **Neon**: create a project at neon.tech and copy the **pooled** connection string.
2. **Vercel**: import the repo as a single project (leave the root directory as the repo root). Vercel reads `vercel.json` and builds both services.
3. Add environment variables to the project:
   - `DATABASE_URL`: the Neon connection string
   - `JWT_SECRET`: a long random string (the API refuses to start in production without it)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`: the admin account, created/updated on each cold start
   - `APP_URL` (your site's address), `MAIL_FROM` and `RESEND_API_KEY` (or `SMTP_URL`): needed to send verification emails
   - `WHATSAPP_NUMBER`: your business WhatsApp number for phone verification (optionally `WHATSAPP_VERIFY_TOKEN` and `WHATSAPP_APP_SECRET`)
   - `VITE_WHATSAPP`, `VITE_PHONE`: your contact numbers (used at build time)
   - `SEED_SAMPLES=true` only if you want the sample listings in production (off by default)
4. Deploy, then check `https://<your-domain>/api/health`.

No service calls another service (the browser calls `/api` through the public rewrite), so there are no bindings. Rate limits are kept in memory per serverless instance, so they are a soft guard, not a strict one.

## Before going live

- Use a strong `JWT_SECRET` and a real `ADMIN_PASSWORD`.
- Set `VITE_WHATSAPP` and `VITE_PHONE`.
- Make sure no sample listings remain unless you want them.
