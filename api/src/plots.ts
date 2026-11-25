import { Router } from "express";
import express from "express";
import { z } from "zod";
import type { Db } from "./db.js";
import { HttpError, parseId, requireAuth, requireVerified } from "./http.js";
import { queueAlerts, queuePriceDropAlerts } from "./alerts.js";
import { fairPrices, priceDrops, priceHistory, recordPrice } from "./pricing.js";
import { warmApcrda } from "./apcrda.js";
import type { Config } from "./config.js";
import { contactQuota } from "./shield.js";
import { notifyUser } from "./push.js";
import { FACINGS, TYPES, buildWhere, filterFields } from "./filters.js";

export const APPROVALS = ["", "CRDA", "DTCP", "RERA", "Gram Panchayat", "Other"] as const;
/** Documents a buyer should ask for. Sellers declare them; only an admin can mark them verified. */
export const DOC_KEYS = ["ec", "saleDeed", "passbook", "layoutApproval", "taxReceipt", "adangal"] as const;
export const MAX_PHOTOS = 8;
export const BUMP_DAYS = 7;

const docFlags = z.object({
  ec: z.boolean().optional(), saleDeed: z.boolean().optional(), passbook: z.boolean().optional(),
  layoutApproval: z.boolean().optional(), taxReceipt: z.boolean().optional(), adangal: z.boolean().optional(),
});
export const cleanDocs = (d: Record<string, boolean | undefined>) =>
  Object.fromEntries(DOC_KEYS.filter((k) => d[k]).map((k) => [k, true]));

export const plotInput = z.object({
  title: z.string().trim().min(3).max(120),
  plotCode: z.string().trim().max(40).default(""),
  // Left out means: dealers hide the number by default, owners and admins show it. An explicit true or false always wins.
  hidePlotCode: z.boolean().optional(),
  village: z.string().trim().min(2).max(60),
  type: z.enum(TYPES),
  facing: z.enum(FACINGS),
  sizeSqYd: z.number().int().min(10).max(100000),
  pricePerSqYd: z.number().int().min(1).max(10_000_000),
  landmark: z.string().trim().max(80).default(""),
  lat: z.number().min(-90).max(90).nullable().default(null),
  lng: z.number().min(-180).max(180).nullable().default(null),
  description: z.string().trim().max(2000).default(""),
  approvalAuthority: z.enum(APPROVALS).default(""),
  approvalNumber: z.string().trim().max(40).default(""),
  docs: docFlags.default({}),
});

const listQuery = z.object({
  ...filterFields,
  minLat: z.coerce.number().optional(),
  maxLat: z.coerce.number().optional(),
  minLng: z.coerce.number().optional(),
  maxLng: z.coerce.number().optional(),
  sort: z.enum(["new", "lo", "hi"]).default("new"),
  page: z.coerce.number().int().min(1).max(40).default(1), // no walking the whole catalogue page by page
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

/** Who posted the listing, for admins only: enough to contact them and to check who they are. */
export async function posters(db: Db, ownerIds: (number | null)[]) {
  const ids = [...new Set(ownerIds.filter((x): x is number => x != null))];
  const map = new Map<number, unknown>();
  if (!ids.length) return map;
  const { rows } = await db.query(
    `SELECT u.id, u.name, u.email, u.phone, u.email_verified, u.phone_verified, u.account_type, u.role, u.created_at,
            (SELECT count(*)::int FROM plots p WHERE p.owner_id = u.id) AS listings,
            (SELECT count(*)::int FROM plots p WHERE p.owner_id = u.id AND p.status = 'approved' AND p.availability = 'active') AS live
     FROM users u WHERE u.id = ANY($1::int[])`, [ids]);
  for (const u of rows as any[]) {
    map.set(u.id, { id: u.id, name: u.name, email: u.email ?? "", phone: u.phone ?? "", emailVerified: !!u.email_verified, phoneVerified: !!u.phone_verified, accountType: u.account_type,
      role: u.role, joinedAt: u.created_at, listings: u.listings, liveListings: u.live });
  }
  return map;
}

export const COLS = `id, owner_id, plot_code, title, village, type, facing, size_sq_yd, price_per_sq_yd,
  (size_sq_yd::bigint * price_per_sq_yd)::float8 AS total_price, landmark, lat, lng, description, status, availability, sold_at, views, bumped_at, badge, created_at, approved_at,
  hide_plot_code, approval_authority, approval_number, docs, verified_owner, verified_approval, verified_docs,
  (SELECT ph.id FROM plot_photos ph WHERE ph.plot_id = plots.id ORDER BY ph.position, ph.id LIMIT 1) AS cover_photo_id,
  (SELECT count(*)::int FROM plot_photos ph WHERE ph.plot_id = plots.id) AS photo_count`;

export const toPlot = (r: any) => ({
  id: r.id,
  ownerId: r.owner_id,
  plotCode: r.plot_code,
  hidePlotCode: !!r.hide_plot_code,
  title: r.title,
  village: r.village,
  type: r.type,
  facing: r.facing,
  sizeSqYd: r.size_sq_yd,
  pricePerSqYd: r.price_per_sq_yd,
  totalPrice: r.total_price,
  landmark: r.landmark,
  lat: r.lat,
  lng: r.lng,
  description: r.description,
  status: r.status,
  availability: r.availability ?? "active",
  soldAt: r.sold_at ?? null,
  views: r.views ?? 0,
  bumpedAt: r.bumped_at ?? null,
  badge: r.badge,
  createdAt: r.created_at,
  approvedAt: r.approved_at,
  // A plot that has an LPS plot number is a CRDA-approved plot by default, even when the owner left the approval blank.
  approvalAuthority: r.approval_authority || (r.plot_code ? "CRDA" : ""),
  approvalNumber: r.approval_number,
  docs: r.docs ?? {},
  verifiedOwner: r.verified_owner,
  verifiedApproval: r.verified_approval,
  verifiedDocs: r.verified_docs ?? {},
  coverPhotoId: r.cover_photo_id ?? null,
  photoCount: r.photo_count ?? 0,
});

/** Recognise the image types we accept from the first bytes, not from the client's claim. */
function sniffImage(b: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length > 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

/** Hides a private plot number from everyone but the owner and admins. The flag stays so pages can say it is private. */
export function redact<T extends { plotCode: string; hidePlotCode: boolean; ownerId: number | null }>(list: T[], user?: { id: number; role: string }) {
  return list.map((p) => (p.hidePlotCode && user?.role !== "admin" && p.ownerId !== user?.id ? { ...p, plotCode: "", plotCodeHidden: true } : p));
}

export function plotsRouter(db: Db, cfg: Config) {
  const r = Router();

  async function ownedPlot(req: express.Request, id: number) {
    const cur = (await db.query("SELECT owner_id, price_per_sq_yd, size_sq_yd, hide_plot_code FROM plots WHERE id = $1", [id])).rows[0];
    if (!cur) throw new HttpError(404, "Plot not found");
    if (req.user!.role !== "admin" && cur.owner_id !== req.user!.id) throw new HttpError(403, "Not your listing");
    return cur;
  }

  /** The same plot code must not be listed twice (live or waiting for review). */
  async function assertCodeFree(code: string, exceptId?: number) {
    if (!code) return;
    const dup = (await db.query(
      "SELECT id FROM plots WHERE lower(plot_code) = lower($1) AND status IN ('pending', 'approved') AND availability <> 'sold' AND ($2::int IS NULL OR id <> $2) LIMIT 1",
      [code, exceptId ?? null])).rows[0];
    if (dup) throw new HttpError(409, "A listing for this plot code already exists on SaraProps, either live or waiting for review.");
  }

  /** Adds the fair-price comparison and any recent price drop to each plot. */
  async function enrich<T extends { id: number; village: string; type: string; pricePerSqYd: number }>(list: T[]) {
    const [fp, pd] = await Promise.all([fairPrices(db, list), priceDrops(db, list.map((p) => p.id))]);
    return list.map((p) => ({ ...p, fairPrice: fp.get(p.id) ?? null, priceDrop: pd.get(p.id) ?? null }));
  }

  r.get("/meta", async (_req, res) => {
    const v = await db.query<{ village: string; n: number; avg: number }>(
      `SELECT village, count(*)::int AS n, avg(price_per_sq_yd)::float8 AS avg
       FROM plots WHERE status = 'approved' AND availability = 'active' GROUP BY village ORDER BY village`);
    const total = v.rows.reduce((s, x) => s + x.n, 0);
    const avg = await db.query<{ a: number | null }>(
      "SELECT avg(price_per_sq_yd)::float8 AS a FROM plots WHERE status = 'approved' AND availability = 'active'");
    const sellers = (await db.query<{ n: number }>("SELECT count(DISTINCT owner_id)::int AS n FROM plots WHERE status = 'approved' AND availability = 'active' AND owner_id IS NOT NULL")).rows[0].n;
    res.json({
      total,
      sellers,
      avgPricePerSqYd: Math.round(avg.rows[0].a ?? 0),
      villages: v.rows.map((x) => ({ name: x.village, count: x.n, avgPricePerSqYd: Math.round(x.avg) })),
    });
  });

  r.get("/plots", async (req, res) => {
    const q = listQuery.parse(req.query);
    const { conds, params } = buildWhere(q);
    const where = conds.join(" AND ");
    const order = q.sort === "lo" ? "size_sq_yd::bigint * price_per_sq_yd ASC"
      : q.sort === "hi" ? "size_sq_yd::bigint * price_per_sq_yd DESC" : "GREATEST(created_at, COALESCE(bumped_at, created_at)) DESC, id DESC";
    const total = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM plots WHERE ${where}`, params);
    const rows = await db.query(
      `SELECT ${COLS} FROM plots WHERE ${where} ORDER BY ${order} LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`, params);
    res.json({ items: redact(await enrich(rows.rows.map(toPlot)), req.user), total: total.rows[0].n, page: q.page, limit: q.limit });
  });

  // Side-by-side comparison of up to four live listings, in the order asked for.
  r.get("/plots/compare", async (req, res) => {
    const raw = z.string().regex(/^\d+(,\d+){0,3}$/, "Pick 1 to 4 plots to compare").parse(req.query.ids);
    const ids = [...new Set(raw.split(",").map(Number))];
    const marks = ids.map((_, i) => `$${i + 1}`).join(",");
    const { rows } = await db.query(`SELECT ${COLS} FROM plots WHERE status = 'approved' AND availability = 'active' AND id IN (${marks})`, ids);
    const byId = new Map(rows.map((x: any) => [x.id, toPlot(x)]));
    res.json(redact(await enrich(ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))), req.user));
  });

  r.get("/plots/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const { rows } = await db.query(`SELECT ${COLS} FROM plots WHERE id = $1`, [id]);
    const p = rows[0];
    const canSee = p && ((p.status === "approved" && p.availability !== "inactive") || req.user?.role === "admin" || (req.user && p.owner_id === req.user.id));
    if (!canSee) throw new HttpError(404, "Plot not found");
    // Count a view when a buyer opens a live listing (not the owner or an admin looking at their own page).
    if (p.status === "approved" && p.availability === "active" && req.user?.id !== p.owner_id && req.user?.role !== "admin") {
      db.query("UPDATE plots SET views = views + 1 WHERE id = $1", [id]).catch(() => undefined);
    }
    const photos = await db.query("SELECT id FROM plot_photos WHERE plot_id = $1 ORDER BY position, id", [id]);
    const [plot] = redact(await enrich([toPlot(p)]), req.user);
    const poster = req.user?.role === "admin" && p.owner_id != null ? (await posters(db, [p.owner_id])).get(p.owner_id) ?? null : undefined;
    // Who a buyer should contact: the dealer or owner who posted a live listing, when they have a verified phone number.
    // Admin-posted plots and unverified numbers fall back to the SaraProps team (contact is null).
    let contact: { id: number; name: string; accountType: string; limited?: boolean; phone: string | null; phoneHint: string } | null = null;
    if (p.status === "approved" && p.availability === "active" && p.owner_id != null) {
      const u = (await db.query("SELECT name, phone, phone_verified, account_type, role FROM users WHERE id = $1", [p.owner_id])).rows[0];
      // The seller's number is only shown to signed-in people, so it can't be scraped and spammed. Everyone else gets a masked hint.
      // Numbers are metered per account per day, so one sign-up cannot harvest every seller's number.
      let limited = false; let reveal = !!req.user;
      if (req.user && req.user.role !== "admin" && req.user.id !== p.owner_id) {
        const seen = (await db.query("SELECT 1 FROM contact_views WHERE user_id = $1 AND seller_id = $2 AND day = CURRENT_DATE", [req.user.id, p.owner_id])).rows.length > 0;
        if (!seen) {
          const used = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM contact_views WHERE user_id = $1 AND day = CURRENT_DATE", [req.user.id])).rows[0].n;
          if (used >= contactQuota(cfg)) { limited = true; reveal = false; }
          else await db.query("INSERT INTO contact_views (user_id, seller_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [req.user.id, p.owner_id]);
        }
      }
      if (u && u.role !== "admin" && u.phone_verified && u.phone) contact = {
        id: p.owner_id, name: u.name, accountType: u.account_type === "owner" ? "owner" : "dealer", ...(limited && { limited: true }),
        phone: reveal ? u.phone : null, phoneHint: `+${String(u.phone).slice(0, 2)} ${String(u.phone).slice(2, 4)}••• •••${String(u.phone).slice(-2)}`,
      };
    }
    // A signed-in buyer who sees the seller's number becomes a lead in the seller's inbox (once per plot). Needs their verified phone to be of use.
    if (contact?.phone && req.user && req.user.role !== "admin" && req.user.id !== p.owner_id) {
      try {
        const b = (await db.query("SELECT name, phone, phone_verified FROM users WHERE id = $1", [req.user.id])).rows[0];
        if (b?.phone && b.phone_verified) {
          const ins = await db.query(
            `INSERT INTO enquiries (plot_id, name, phone, message, source, user_id, consent_at) VALUES ($1,$2,$3,'','view',$4, now()) ON CONFLICT DO NOTHING`,
            [id, b.name, b.phone, req.user.id]);
          if (ins.rowCount) await notifyUser(db, cfg, p.owner_id, { title: "A buyer viewed your number", body: `${b.name} viewed your number on ${p.title}`, url: "/account?tab=enquiries" });
        }
      } catch (e) { console.error("Could not record the buyer lead:", e instanceof Error ? e.message : e); }
    }
    res.json({ ...plot, contact, photoIds: photos.rows.map((x: any) => x.id), priceHistory: await priceHistory(db, id), ...(poster !== undefined && { poster }) });
  });

  // A seller's public page: who they are and their live plots. No phone or email; buyers reach them through the plot page.
  r.get("/sellers/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const u = (await db.query("SELECT id, name, account_type, role, phone_verified, email_verified, created_at FROM users WHERE id = $1", [id])).rows[0];
    if (!u || u.role === "admin") throw new HttpError(404, "Seller not found");
    const { rows } = await db.query(`SELECT ${COLS} FROM plots WHERE owner_id = $1 AND status = 'approved' AND availability = 'active' ORDER BY approved_at DESC NULLS LAST, id DESC`, [id]);
    const stats = (await db.query(
      `SELECT count(*) FILTER (WHERE availability = 'sold')::int AS sold, count(*)::int AS total FROM plots WHERE owner_id = $1 AND status = 'approved'`, [id])).rows[0];
    res.json({
      id: u.id, name: u.name, accountType: u.account_type === "owner" ? "owner" : "dealer", phoneVerified: !!u.phone_verified, emailVerified: !!u.email_verified,
      joinedAt: u.created_at, liveListings: rows.length, soldListings: stats.sold, totalListings: stats.total,
      plots: redact(await enrich(rows.map(toPlot)), req.user),
    });
  });

  async function nearby(p: any, user?: { id: number; role: string }, limit = 4) {
    if (p.lat == null || p.lng == null) return [];
    const { rows } = await db.query(
      `SELECT ${COLS}, (sqrt(power(lat - $2::float8, 2) + power((lng - $3::float8) * cos(radians($2::float8)), 2)) * 111.32)::float8 AS distance_km
       FROM plots WHERE status = 'approved' AND availability = 'active' AND id <> $1 AND lat IS NOT NULL AND lng IS NOT NULL
       ORDER BY distance_km ASC LIMIT ${limit}`, [p.id, p.lat, p.lng]);
    return redact(await enrich(rows.map((x: any) => ({ ...toPlot(x), distanceKm: Math.round(x.distance_km * 100) / 100 }))), user);
  }

  async function villageStats(village: string) {
    const { rows } = await db.query(
      `SELECT count(*)::int AS n, avg(price_per_sq_yd)::float8 AS avg,
         min(size_sq_yd::bigint * price_per_sq_yd)::float8 AS min_total, max(size_sq_yd::bigint * price_per_sq_yd)::float8 AS max_total,
         (count(*) FILTER (WHERE created_at > now() - interval '30 days'))::int AS new30
       FROM plots WHERE status = 'approved' AND availability = 'active' AND village = $1`, [village]);
    const x = rows[0];
    return { village, count: x.n, avgPricePerSqYd: Math.round(x.avg ?? 0), minTotal: x.min_total ?? 0, maxTotal: x.max_total ?? 0, newLast30Days: x.new30 };
  }

  r.get("/villages/:name", async (req, res) => {
    const name = String(req.params.name);
    const stats = await villageStats(name);
    if (!stats.count) throw new HttpError(404, "No listings for this location");
    res.json(stats);
  });

  r.get("/plots/:id/nearby", async (req, res) => {
    const id = parseId(req.params.id);
    const p = (await db.query("SELECT id, lat, lng FROM plots WHERE id = $1 AND status = 'approved'", [id])).rows[0];
    if (!p) throw new HttpError(404, "Plot not found");
    res.json(await nearby(p, req.user));
  });

  // Plot-code lookup: the plot plus location context, nearby plots and area price stats.
  r.get("/plot-code/:code", async (req, res) => {
    const code = z.string().trim().min(2).max(40).parse(req.params.code);
    const { rows } = await db.query(`SELECT ${COLS} FROM plots WHERE status = 'approved' AND availability = 'active' AND NOT hide_plot_code AND lower(plot_code) = lower($1) LIMIT 1`, [code]);
    if (!rows[0]) throw new HttpError(404, "No plot found with that code");
    res.json({ plot: (await enrich([toPlot(rows[0])]))[0], village: await villageStats(rows[0].village), nearby: await nearby(rows[0], req.user) });
  });

  r.post("/plots", requireAuth, requireVerified(db, cfg.requirePhoneVerified), async (req, res) => {
    const d = plotInput.parse(req.body);
    if (d.plotCode && !d.approvalAuthority) d.approvalAuthority = "CRDA";
    const admin = req.user!.role === "admin";
    await assertCodeFree(d.plotCode);
    const who = (await db.query("SELECT phone, account_type FROM users WHERE id = $1", [req.user!.id])).rows[0];
    const hide = d.hidePlotCode ?? (!admin && who?.account_type !== "owner");
    if (!admin) {
      const u = who;
      if (!u?.phone) throw new HttpError(400, "Add your phone number to your account first, so buyers and our team can reach you.");
    }
    const { rows } = await db.query(
      `INSERT INTO plots (owner_id, plot_code, title, village, type, facing, size_sq_yd, price_per_sq_yd, landmark, lat, lng, description,
         status, approved_at, approval_authority, approval_number, docs, hide_plot_code)
       VALUES ($1,$13,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $12 = 'approved' THEN now() END, $14,$15,$16::jsonb,$17) RETURNING ${COLS}`,
      [req.user!.id, d.title, d.village, d.type, d.facing, d.sizeSqYd, d.pricePerSqYd, d.landmark, d.lat, d.lng, d.description,
        admin ? "approved" : "pending", d.plotCode, d.approvalAuthority, d.approvalNumber, JSON.stringify(cleanDocs(d.docs)), hide]);
    await recordPrice(db, rows[0].id, d.pricePerSqYd, d.sizeSqYd);
    if (admin) {
      await queueAlerts(db, rows[0].id);
      await warmApcrda(db, cfg, rows[0].plot_code); // ready before the first visitor arrives
    }
    res.status(201).json(toPlot(rows[0]));
  });

  r.put("/plots/:id", requireAuth, requireVerified(db, cfg.requirePhoneVerified), async (req, res) => {
    const id = parseId(req.params.id);
    const d = plotInput.parse(req.body);
    if (d.plotCode && !d.approvalAuthority) d.approvalAuthority = "CRDA";
    const before = await ownedPlot(req, id);
    await assertCodeFree(d.plotCode, id);
    const admin = req.user!.role === "admin";
    // Owner edits go back to review and clear admin verification of approval/documents,
    // because the claims may have changed. Admin edits keep status and verification.
    const { rows } = await db.query(
      `UPDATE plots SET plot_code=$13, title=$2, village=$3, type=$4, facing=$5, size_sq_yd=$6, price_per_sq_yd=$7, landmark=$8,
         lat=$9, lng=$10, description=$11, status = CASE WHEN $12 THEN status ELSE 'pending' END,
         approval_authority=$14, approval_number=$15, docs=$16::jsonb, hide_plot_code=$17,
         verified_approval = CASE WHEN $12 THEN verified_approval ELSE false END,
         verified_docs = CASE WHEN $12 THEN verified_docs ELSE '{}'::jsonb END
       WHERE id = $1 RETURNING ${COLS}`,
      [id, d.title, d.village, d.type, d.facing, d.sizeSqYd, d.pricePerSqYd, d.landmark, d.lat, d.lng, d.description, admin, d.plotCode,
        d.approvalAuthority, d.approvalNumber, JSON.stringify(cleanDocs(d.docs)), d.hidePlotCode ?? before.hide_plot_code]);
    if (d.pricePerSqYd !== before.price_per_sq_yd || d.sizeSqYd !== before.size_sq_yd) {
      await recordPrice(db, id, d.pricePerSqYd, d.sizeSqYd);
      if (rows[0].status === "approved") await queuePriceDropAlerts(db, id);
    }
    res.json(toPlot(rows[0]));
  });

  // The seller (or an admin) takes a listing off the market, brings it back, or marks it sold.
  r.patch("/plots/:id/availability", requireAuth, async (req, res) => {
    const id = parseId(req.params.id);
    const { availability } = z.object({ availability: z.enum(["active", "inactive", "sold"]) }).parse(req.body);
    await ownedPlot(req, id);
    const { rows } = await db.query(
      `UPDATE plots SET availability = $2, sold_at = CASE WHEN $2 = 'sold' THEN now() ELSE NULL END WHERE id = $1 RETURNING ${COLS}`, [id, availability]);
    res.json(toPlot(rows[0]));
  });

  // Brings a live listing back to the top of "newest". Once a week per listing.
  r.post("/plots/:id/bump", requireAuth, async (req, res) => {
    const id = parseId(req.params.id);
    await ownedPlot(req, id);
    const cur = (await db.query("SELECT status, availability, bumped_at, created_at FROM plots WHERE id = $1", [id])).rows[0];
    if (cur.status !== "approved" || cur.availability !== "active") throw new HttpError(409, "Only live listings can be moved to the top.");
    const last = new Date(cur.bumped_at ?? cur.created_at).getTime();
    const next = last + BUMP_DAYS * 86_400_000;
    if (Date.now() < next) throw new HttpError(429, `You can move this listing to the top again on ${new Date(next).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}.`);
    const { rows } = await db.query(`UPDATE plots SET bumped_at = now() WHERE id = $1 RETURNING ${COLS}`, [id]);
    res.json(toPlot(rows[0]));
  });

  r.delete("/plots/:id", requireAuth, async (req, res) => {
    const id = parseId(req.params.id);
    await ownedPlot(req, id);
    await db.query("DELETE FROM plots WHERE id = $1", [id]);
    res.status(204).end();
  });

  // --- Photos (stored in the database; the browser resizes to a few hundred KB before upload) ---
  r.get("/photos/:id", async (req, res) => {
    const row = (await db.query("SELECT content_type, data FROM plot_photos WHERE id = $1", [parseId(req.params.id)])).rows[0];
    if (!row) throw new HttpError(404, "Photo not found");
    res.set({
      "content-type": row.content_type,
      "cache-control": "public, max-age=31536000, immutable",
      "cross-origin-resource-policy": "cross-origin",
      "x-content-type-options": "nosniff",
    });
    res.send(Buffer.from(row.data));
  });

  r.post("/plots/:id/photos", requireAuth, requireVerified(db, cfg.requirePhoneVerified),
    express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "3mb" }),
    async (req, res) => {
      const id = parseId(req.params.id);
      await ownedPlot(req, id);
      const body = req.body as unknown;
      if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(415, "Send a JPEG, PNG or WebP image");
      const type = sniffImage(body);
      if (!type) throw new HttpError(415, "That file is not a valid JPEG, PNG or WebP image");
      const n = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM plot_photos WHERE plot_id = $1", [id])).rows[0].n;
      if (n >= MAX_PHOTOS) throw new HttpError(400, `A listing can have at most ${MAX_PHOTOS} photos`);
      const { rows } = await db.query(
        "INSERT INTO plot_photos (plot_id, content_type, data, position) VALUES ($1,$2,$3,$4) RETURNING id",
        [id, type, body, n]);
      res.status(201).json({ id: rows[0].id });
    });

  r.delete("/plots/:id/photos/:photoId", requireAuth, async (req, res) => {
    const id = parseId(req.params.id);
    await ownedPlot(req, id);
    await db.query("DELETE FROM plot_photos WHERE id = $1 AND plot_id = $2", [parseId(req.params.photoId), id]);
    res.status(204).end();
  });

  r.get("/my/plots", requireAuth, async (req, res) => {
    const { rows } = await db.query(`SELECT ${COLS} FROM plots WHERE owner_id = $1 ORDER BY created_at DESC`, [req.user!.id]);
    const enq = await db.query<{ plot_id: number; n: number }>(
      "SELECT e.plot_id, count(*)::int AS n FROM enquiries e JOIN plots p ON p.id = e.plot_id WHERE p.owner_id = $1 GROUP BY e.plot_id", [req.user!.id]);
    const counts = new Map(enq.rows.map((x) => [x.plot_id, x.n]));
    res.json((await enrich(rows.map(toPlot))).map((p) => ({ ...p, enquiryCount: counts.get(p.id) ?? 0 })));
  });


  return r;
}
