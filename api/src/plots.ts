import { Router } from "express";
import express from "express";
import { z } from "zod";
import type { Db } from "./db.js";
import { HttpError, parseId, requireAuth, requireVerified } from "./http.js";
import { queueAlerts, queuePriceDropAlerts } from "./alerts.js";
import { fairPrices, priceDrops, priceHistory, recordPrice } from "./pricing.js";
import { warmApcrda } from "./apcrda.js";
import type { Config } from "./config.js";
import { FACINGS, TYPES, buildWhere, filterFields } from "./filters.js";

export const APPROVALS = ["", "CRDA", "DTCP", "RERA", "Gram Panchayat", "Other"] as const;
/** Documents a buyer should ask for. Sellers declare them; only an admin can mark them verified. */
export const DOC_KEYS = ["ec", "saleDeed", "passbook", "layoutApproval", "taxReceipt", "adangal"] as const;
export const MAX_PHOTOS = 8;

const docFlags = z.object({
  ec: z.boolean().optional(), saleDeed: z.boolean().optional(), passbook: z.boolean().optional(),
  layoutApproval: z.boolean().optional(), taxReceipt: z.boolean().optional(), adangal: z.boolean().optional(),
});
export const cleanDocs = (d: Record<string, boolean | undefined>) =>
  Object.fromEntries(DOC_KEYS.filter((k) => d[k]).map((k) => [k, true]));

export const plotInput = z.object({
  title: z.string().trim().min(3).max(120),
  plotCode: z.string().trim().max(40).default(""),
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
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const COLS = `id, owner_id, plot_code, title, village, type, facing, size_sq_yd, price_per_sq_yd,
  (size_sq_yd::bigint * price_per_sq_yd)::float8 AS total_price, landmark, lat, lng, description, status, badge, created_at, approved_at,
  approval_authority, approval_number, docs, verified_owner, verified_approval, verified_docs,
  (SELECT ph.id FROM plot_photos ph WHERE ph.plot_id = plots.id ORDER BY ph.position, ph.id LIMIT 1) AS cover_photo_id,
  (SELECT count(*)::int FROM plot_photos ph WHERE ph.plot_id = plots.id) AS photo_count`;

export const toPlot = (r: any) => ({
  id: r.id,
  ownerId: r.owner_id,
  plotCode: r.plot_code,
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
  badge: r.badge,
  createdAt: r.created_at,
  approvedAt: r.approved_at,
  approvalAuthority: r.approval_authority,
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

export function plotsRouter(db: Db, cfg: Config) {
  const r = Router();

  async function ownedPlot(req: express.Request, id: number) {
    const cur = (await db.query("SELECT owner_id, price_per_sq_yd, size_sq_yd FROM plots WHERE id = $1", [id])).rows[0];
    if (!cur) throw new HttpError(404, "Plot not found");
    if (req.user!.role !== "admin" && cur.owner_id !== req.user!.id) throw new HttpError(403, "Not your listing");
    return cur;
  }

  /** The same plot code must not be listed twice (live or waiting for review). */
  async function assertCodeFree(code: string, exceptId?: number) {
    if (!code) return;
    const dup = (await db.query(
      "SELECT id FROM plots WHERE lower(plot_code) = lower($1) AND status IN ('pending', 'approved') AND ($2::int IS NULL OR id <> $2) LIMIT 1",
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
       FROM plots WHERE status = 'approved' GROUP BY village ORDER BY village`);
    const total = v.rows.reduce((s, x) => s + x.n, 0);
    const avg = await db.query<{ a: number | null }>(
      "SELECT avg(price_per_sq_yd)::float8 AS a FROM plots WHERE status = 'approved'");
    res.json({
      total,
      avgPricePerSqYd: Math.round(avg.rows[0].a ?? 0),
      villages: v.rows.map((x) => ({ name: x.village, count: x.n, avgPricePerSqYd: Math.round(x.avg) })),
    });
  });

  r.get("/plots", async (req, res) => {
    const q = listQuery.parse(req.query);
    const { conds, params } = buildWhere(q);
    const where = conds.join(" AND ");
    const order = q.sort === "lo" ? "size_sq_yd::bigint * price_per_sq_yd ASC"
      : q.sort === "hi" ? "size_sq_yd::bigint * price_per_sq_yd DESC" : "created_at DESC, id DESC";
    const total = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM plots WHERE ${where}`, params);
    const rows = await db.query(
      `SELECT ${COLS} FROM plots WHERE ${where} ORDER BY ${order} LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`, params);
    res.json({ items: await enrich(rows.rows.map(toPlot)), total: total.rows[0].n, page: q.page, limit: q.limit });
  });

  // Side-by-side comparison of up to four live listings, in the order asked for.
  r.get("/plots/compare", async (req, res) => {
    const raw = z.string().regex(/^\d+(,\d+){0,3}$/, "Pick 1 to 4 plots to compare").parse(req.query.ids);
    const ids = [...new Set(raw.split(",").map(Number))];
    const marks = ids.map((_, i) => `$${i + 1}`).join(",");
    const { rows } = await db.query(`SELECT ${COLS} FROM plots WHERE status = 'approved' AND id IN (${marks})`, ids);
    const byId = new Map(rows.map((x: any) => [x.id, toPlot(x)]));
    res.json(await enrich(ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))));
  });

  r.get("/plots/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const { rows } = await db.query(`SELECT ${COLS} FROM plots WHERE id = $1`, [id]);
    const p = rows[0];
    const canSee = p && (p.status === "approved" || req.user?.role === "admin" || (req.user && p.owner_id === req.user.id));
    if (!canSee) throw new HttpError(404, "Plot not found");
    const photos = await db.query("SELECT id FROM plot_photos WHERE plot_id = $1 ORDER BY position, id", [id]);
    const [plot] = await enrich([toPlot(p)]);
    res.json({ ...plot, photoIds: photos.rows.map((x: any) => x.id), priceHistory: await priceHistory(db, id) });
  });

  async function nearby(p: any, limit = 4) {
    if (p.lat == null || p.lng == null) return [];
    const { rows } = await db.query(
      `SELECT ${COLS}, (sqrt(power(lat - $2::float8, 2) + power((lng - $3::float8) * cos(radians($2::float8)), 2)) * 111.32)::float8 AS distance_km
       FROM plots WHERE status = 'approved' AND id <> $1 AND lat IS NOT NULL AND lng IS NOT NULL
       ORDER BY distance_km ASC LIMIT ${limit}`, [p.id, p.lat, p.lng]);
    return enrich(rows.map((x: any) => ({ ...toPlot(x), distanceKm: Math.round(x.distance_km * 100) / 100 })));
  }

  async function villageStats(village: string) {
    const { rows } = await db.query(
      `SELECT count(*)::int AS n, avg(price_per_sq_yd)::float8 AS avg,
         min(size_sq_yd::bigint * price_per_sq_yd)::float8 AS min_total, max(size_sq_yd::bigint * price_per_sq_yd)::float8 AS max_total,
         (count(*) FILTER (WHERE created_at > now() - interval '30 days'))::int AS new30
       FROM plots WHERE status = 'approved' AND village = $1`, [village]);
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
    res.json(await nearby(p));
  });

  // Plot-code lookup: the plot plus location context, nearby plots and area price stats.
  r.get("/plot-code/:code", async (req, res) => {
    const code = z.string().trim().min(2).max(40).parse(req.params.code);
    const { rows } = await db.query(`SELECT ${COLS} FROM plots WHERE status = 'approved' AND lower(plot_code) = lower($1) LIMIT 1`, [code]);
    if (!rows[0]) throw new HttpError(404, "No plot found with that code");
    res.json({ plot: (await enrich([toPlot(rows[0])]))[0], village: await villageStats(rows[0].village), nearby: await nearby(rows[0]) });
  });

  r.post("/plots", requireAuth, requireVerified(db, cfg.requirePhoneVerified), async (req, res) => {
    const d = plotInput.parse(req.body);
    const admin = req.user!.role === "admin";
    await assertCodeFree(d.plotCode);
    if (!admin) {
      const u = (await db.query("SELECT phone FROM users WHERE id = $1", [req.user!.id])).rows[0];
      if (!u?.phone) throw new HttpError(400, "Add your phone number to your account first, so buyers and our team can reach you.");
    }
    const { rows } = await db.query(
      `INSERT INTO plots (owner_id, plot_code, title, village, type, facing, size_sq_yd, price_per_sq_yd, landmark, lat, lng, description,
         status, approved_at, approval_authority, approval_number, docs)
       VALUES ($1,$13,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $12 = 'approved' THEN now() END, $14,$15,$16::jsonb) RETURNING ${COLS}`,
      [req.user!.id, d.title, d.village, d.type, d.facing, d.sizeSqYd, d.pricePerSqYd, d.landmark, d.lat, d.lng, d.description,
        admin ? "approved" : "pending", d.plotCode, d.approvalAuthority, d.approvalNumber, JSON.stringify(cleanDocs(d.docs))]);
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
    const before = await ownedPlot(req, id);
    await assertCodeFree(d.plotCode, id);
    const admin = req.user!.role === "admin";
    // Owner edits go back to review and clear admin verification of approval/documents,
    // because the claims may have changed. Admin edits keep status and verification.
    const { rows } = await db.query(
      `UPDATE plots SET plot_code=$13, title=$2, village=$3, type=$4, facing=$5, size_sq_yd=$6, price_per_sq_yd=$7, landmark=$8,
         lat=$9, lng=$10, description=$11, status = CASE WHEN $12 THEN status ELSE 'pending' END,
         approval_authority=$14, approval_number=$15, docs=$16::jsonb,
         verified_approval = CASE WHEN $12 THEN verified_approval ELSE false END,
         verified_docs = CASE WHEN $12 THEN verified_docs ELSE '{}'::jsonb END
       WHERE id = $1 RETURNING ${COLS}`,
      [id, d.title, d.village, d.type, d.facing, d.sizeSqYd, d.pricePerSqYd, d.landmark, d.lat, d.lng, d.description, admin, d.plotCode,
        d.approvalAuthority, d.approvalNumber, JSON.stringify(cleanDocs(d.docs))]);
    if (d.pricePerSqYd !== before.price_per_sq_yd || d.sizeSqYd !== before.size_sq_yd) {
      await recordPrice(db, id, d.pricePerSqYd, d.sizeSqYd);
      if (rows[0].status === "approved") await queuePriceDropAlerts(db, id);
    }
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
    res.json(await enrich(rows.map(toPlot)));
  });

  r.get("/favorites", requireAuth, async (req, res) => {
    const { rows } = await db.query(
      `SELECT ${COLS} FROM plots WHERE status = 'approved' AND id IN (SELECT plot_id FROM favorites WHERE user_id = $1) ORDER BY id DESC`,
      [req.user!.id]);
    res.json(await enrich(rows.map(toPlot)));
  });

  r.get("/favorites/ids", requireAuth, async (req, res) => {
    const { rows } = await db.query("SELECT plot_id FROM favorites WHERE user_id = $1", [req.user!.id]);
    res.json(rows.map((x: any) => x.plot_id));
  });

  r.put("/favorites/:id", requireAuth, async (req, res) => {
    const id = parseId(req.params.id);
    const ok = (await db.query("SELECT 1 FROM plots WHERE id = $1 AND status = 'approved'", [id])).rows.length;
    if (!ok) throw new HttpError(404, "Plot not found");
    await db.query("INSERT INTO favorites (user_id, plot_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [req.user!.id, id]);
    res.status(204).end();
  });

  r.delete("/favorites/:id", requireAuth, async (req, res) => {
    await db.query("DELETE FROM favorites WHERE user_id = $1 AND plot_id = $2", [req.user!.id, parseId(req.params.id)]);
    res.status(204).end();
  });

  return r;
}
