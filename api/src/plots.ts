import { Router } from "express";
import { z } from "zod";
import type { Db } from "./db.js";
import { HttpError, parseId, requireAuth } from "./http.js";

const TYPES = ["Residential", "Commercial"] as const;
const FACINGS = ["East", "West", "North", "South", "North-East", "North-West", "South-East", "South-West"] as const;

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
});

const listQuery = z.object({
  type: z.enum(TYPES).optional(),
  village: z.string().max(60).optional(),
  facing: z.enum(FACINGS).optional(),
  minSize: z.coerce.number().int().min(0).optional(),
  maxSize: z.coerce.number().int().min(0).optional(),
  minLat: z.coerce.number().optional(),
  maxLat: z.coerce.number().optional(),
  minLng: z.coerce.number().optional(),
  maxLng: z.coerce.number().optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  q: z.string().trim().max(80).optional(),
  sort: z.enum(["new", "lo", "hi"]).default("new"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const COLS = `id, owner_id, plot_code, title, village, type, facing, size_sq_yd, price_per_sq_yd,
  (size_sq_yd::bigint * price_per_sq_yd)::float8 AS total_price, landmark, lat, lng, description, status, badge, created_at`;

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
});

export function plotsRouter(db: Db) {
  const r = Router();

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
    const conds = ["status = 'approved'"];
    const params: unknown[] = [];
    // Each "?" in sql is replaced by the same positional parameter.
    const add = (sql: string, v: unknown) => { params.push(v); conds.push(sql.replaceAll("?", `$${params.length}`)); };
    if (q.type) add("type = ?", q.type);
    if (q.village) add("village = ?", q.village);
    if (q.facing) add("facing = ?", q.facing);
    if (q.minSize) add("size_sq_yd >= ?", q.minSize);
    if (q.maxSize) add("size_sq_yd <= ?", q.maxSize);
    if (q.minLat !== undefined && q.maxLat !== undefined && q.minLng !== undefined && q.maxLng !== undefined) {
      add("lat BETWEEN ? AND", q.minLat); params.push(q.maxLat);
      conds[conds.length - 1] += ` $${params.length}`;
      add("lng BETWEEN ? AND", q.minLng); params.push(q.maxLng);
      conds[conds.length - 1] += ` $${params.length}`;
    }
    if (q.maxPrice) add("size_sq_yd::bigint * price_per_sq_yd <= ?", q.maxPrice);
    if (q.q) add("(title ILIKE ? OR village ILIKE ? OR landmark ILIKE ?)", `%${q.q.replace(/[%_\\]/g, "\\$&")}%`);
    const where = conds.join(" AND ");
    const order = q.sort === "lo" ? "size_sq_yd::bigint * price_per_sq_yd ASC"
      : q.sort === "hi" ? "size_sq_yd::bigint * price_per_sq_yd DESC" : "created_at DESC, id DESC";
    const total = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM plots WHERE ${where}`, params);
    const rows = await db.query(
      `SELECT ${COLS} FROM plots WHERE ${where} ORDER BY ${order} LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`, params);
    res.json({ items: rows.rows.map(toPlot), total: total.rows[0].n, page: q.page, limit: q.limit });
  });

  r.get("/plots/:id", async (req, res) => {
    const id = parseId(req.params.id);
    const { rows } = await db.query(`SELECT ${COLS} FROM plots WHERE id = $1`, [id]);
    const p = rows[0];
    const canSee = p && (p.status === "approved" || req.user?.role === "admin" || (req.user && p.owner_id === req.user.id));
    if (!canSee) throw new HttpError(404, "Plot not found");
    res.json(toPlot(p));
  });

  async function nearby(p: any, limit = 4) {
    if (p.lat == null || p.lng == null) return [];
    const { rows } = await db.query(
      `SELECT ${COLS}, (sqrt(power(lat - $2::float8, 2) + power((lng - $3::float8) * cos(radians($2::float8)), 2)) * 111.32)::float8 AS distance_km
       FROM plots WHERE status = 'approved' AND id <> $1 AND lat IS NOT NULL AND lng IS NOT NULL
       ORDER BY distance_km ASC LIMIT ${limit}`, [p.id, p.lat, p.lng]);
    return rows.map((x: any) => ({ ...toPlot(x), distanceKm: Math.round(x.distance_km * 100) / 100 }));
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
    res.json({ plot: toPlot(rows[0]), village: await villageStats(rows[0].village), nearby: await nearby(rows[0]) });
  });

  r.post("/plots", requireAuth, async (req, res) => {
    const d = plotInput.parse(req.body);
    const status = req.user!.role === "admin" ? "approved" : "pending";
    const { rows } = await db.query(
      `INSERT INTO plots (owner_id, plot_code, title, village, type, facing, size_sq_yd, price_per_sq_yd, landmark, lat, lng, description, status)
       VALUES ($1,$13,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${COLS}`,
      [req.user!.id, d.title, d.village, d.type, d.facing, d.sizeSqYd, d.pricePerSqYd, d.landmark, d.lat, d.lng, d.description, status, d.plotCode]);
    res.status(201).json(toPlot(rows[0]));
  });

  r.put("/plots/:id", requireAuth, async (req, res) => {
    const id = parseId(req.params.id);
    const d = plotInput.parse(req.body);
    const cur = (await db.query("SELECT owner_id FROM plots WHERE id = $1", [id])).rows[0];
    if (!cur) throw new HttpError(404, "Plot not found");
    const admin = req.user!.role === "admin";
    if (!admin && cur.owner_id !== req.user!.id) throw new HttpError(403, "Not your listing");
    // Owner edits go back to review; admin edits keep the current status.
    const { rows } = await db.query(
      `UPDATE plots SET plot_code=$13, title=$2, village=$3, type=$4, facing=$5, size_sq_yd=$6, price_per_sq_yd=$7, landmark=$8,
         lat=$9, lng=$10, description=$11, status = CASE WHEN $12 THEN status ELSE 'pending' END
       WHERE id = $1 RETURNING ${COLS}`,
      [id, d.title, d.village, d.type, d.facing, d.sizeSqYd, d.pricePerSqYd, d.landmark, d.lat, d.lng, d.description, admin, d.plotCode]);
    res.json(toPlot(rows[0]));
  });

  r.delete("/plots/:id", requireAuth, async (req, res) => {
    const id = parseId(req.params.id);
    const cur = (await db.query("SELECT owner_id FROM plots WHERE id = $1", [id])).rows[0];
    if (!cur) throw new HttpError(404, "Plot not found");
    if (req.user!.role !== "admin" && cur.owner_id !== req.user!.id) throw new HttpError(403, "Not your listing");
    await db.query("DELETE FROM plots WHERE id = $1", [id]);
    res.status(204).end();
  });

  r.get("/my/plots", requireAuth, async (req, res) => {
    const { rows } = await db.query(`SELECT ${COLS} FROM plots WHERE owner_id = $1 ORDER BY created_at DESC`, [req.user!.id]);
    res.json(rows.map(toPlot));
  });

  r.get("/favorites", requireAuth, async (req, res) => {
    const { rows } = await db.query(
      `SELECT ${COLS} FROM plots WHERE status = 'approved' AND id IN (SELECT plot_id FROM favorites WHERE user_id = $1) ORDER BY id DESC`,
      [req.user!.id]);
    res.json(rows.map(toPlot));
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
