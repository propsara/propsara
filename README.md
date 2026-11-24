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
| `/buy` | Search and filter plots (URL-driven filters, pagination) |
| `/plots/:id` | Plot detail, enquiry form, nearby plots, map |
| `/locations/:village` | Location page with stats and budget quick-picks |
| `/map` | Map search with filters and "search as I move" |
| `/plot-code` | Plot code lookup with area price context |
| `/requirement`, `/contact` | Buyer requirement and contact forms |
| `/login`, `/register` | Accounts |
| `/favorites`, `/post`, `/my-listings` | Signed-in: favorites, post and manage listings |
| `/admin` | Admin: approve or reject listings, view enquiries and requirements |

## API (all under `/api`)

Public: `GET /meta`, `GET /plots` (type, village, facing, minSize, maxSize, maxPrice, q, sort, page, limit, minLat/maxLat/minLng/maxLng), `GET /plots/:id`, `GET /plots/:id/nearby`, `GET /villages/:name`, `GET /plot-code/:code`, `POST /enquiries`, `POST /requirements`, `POST /auth/register`, `POST /auth/login`.

Signed in: `GET /auth/me`, `POST|PUT|DELETE /plots`, `GET /my/plots`, `GET /favorites`, `GET /favorites/ids`, `PUT|DELETE /favorites/:id`.

Admin: `GET /admin/stats`, `GET /admin/plots?status=`, `PATCH /admin/plots/:id/status`, `GET /admin/enquiries`, `GET /admin/requirements`.

New listings from regular users start as `pending` and appear publicly only after an admin approves them. Editing a listing sends it back to review.

## Before going live

- Set a strong `JWT_SECRET` and a real `ADMIN_PASSWORD` (the API refuses to start in production without `JWT_SECRET`).
- Set `VITE_WHATSAPP` and `VITE_PHONE` in `web/.env.local`.
- Set `CORS_ORIGIN` to your site's URL and point `DATABASE_URL` at Neon.
- Replace the sample listings (they are marked "Sample listing").
