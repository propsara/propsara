import { Router } from "express";
import { z } from "zod";
import type { Db } from "./db.js";
import { HttpError, parseId, requireAdmin, requireAuth, requireVerified } from "./http.js";
import { buildWhere, filterQuery, type Filters } from "./filters.js";
import { phoneField as phone } from "./phone.js";
import { priceDrops } from "./pricing.js";

const savedInput = z.object({ name: z.string().trim().min(2).max(80), phone, query: filterQuery });
const MAX_SAVED_PER_USER = 10;

/** Records an alert for every saved search that matches this (just approved) plot. */
export async function queueAlerts(db: Db, plotId: number): Promise<void> {
  const searches = (await db.query("SELECT id, query FROM saved_searches ORDER BY id LIMIT 2000")).rows;
  for (const s of searches) {
    const filters = filterQuery.safeParse(s.query);
    if (!filters.success) continue;
    const { conds, params, add } = buildWhere(filters.data as Filters);
    add("id = ?", plotId);
    const hit = await db.query(`SELECT 1 FROM plots WHERE ${conds.join(" AND ")} LIMIT 1`, params);
    if (hit.rows.length) {
      await db.query(
        `INSERT INTO search_alerts (saved_search_id, plot_id) SELECT $1, $2
         WHERE NOT EXISTS (SELECT 1 FROM search_alerts WHERE saved_search_id = $1 AND plot_id = $2 AND kind = 'new')`, [s.id, plotId]);
    }
  }
}

/** When an approved plot's price was just reduced, tells every saved search it matches (once per reduction). */
export async function queuePriceDropAlerts(db: Db, plotId: number): Promise<void> {
  const drop = (await priceDrops(db, [plotId])).get(plotId);
  if (!drop) return;
  const note = `Price dropped ${drop.pct}%: ₹${drop.fromPerSqYd.toLocaleString("en-IN")} to ₹${drop.toPerSqYd.toLocaleString("en-IN")} per sq.yd`;
  const searches = (await db.query("SELECT id, query FROM saved_searches ORDER BY id LIMIT 2000")).rows;
  for (const s of searches) {
    const filters = filterQuery.safeParse(s.query);
    if (!filters.success) continue;
    const { conds, params, add } = buildWhere(filters.data as Filters);
    add("id = ?", plotId);
    if (!(await db.query(`SELECT 1 FROM plots WHERE ${conds.join(" AND ")} LIMIT 1`, params)).rows.length) continue;
    await db.query(
      `INSERT INTO search_alerts (saved_search_id, plot_id, kind, history_id, note) SELECT $1, $2, 'drop', $3, $4
       WHERE NOT EXISTS (SELECT 1 FROM search_alerts WHERE saved_search_id = $1 AND plot_id = $2 AND kind = 'drop' AND history_id = $3)`,
      [s.id, plotId, drop.historyId, note]);
  }
}

export function savedSearchRouter(db: Db) {
  const r = Router();
  r.use(requireAuth);

  r.get("/", async (req, res) => {
    const rows = (await db.query(
      "SELECT id, name, phone, query, created_at, last_checked_at FROM saved_searches WHERE user_id = $1 ORDER BY created_at DESC",
      [req.user!.id])).rows;
    const out = [];
    for (const s of rows) {
      const filters = filterQuery.parse(s.query);
      const { conds, params, add } = buildWhere(filters as Filters);
      add("approved_at > ?", s.last_checked_at);
      const n = (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM plots WHERE ${conds.join(" AND ")}`, params)).rows[0].n;
      out.push({ id: s.id, name: s.name, phone: s.phone, query: filters, createdAt: s.created_at, newCount: n });
    }
    res.json(out);
  });

  r.post("/", requireVerified(db), async (req, res) => {
    const d = savedInput.parse(req.body);
    const n = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM saved_searches WHERE user_id = $1", [req.user!.id])).rows[0].n;
    if (n >= MAX_SAVED_PER_USER) throw new HttpError(400, `You can save up to ${MAX_SAVED_PER_USER} searches`);
    const { rows } = await db.query(
      "INSERT INTO saved_searches (user_id, name, phone, query) VALUES ($1,$2,$3,$4::jsonb) RETURNING id",
      [req.user!.id, d.name, d.phone, JSON.stringify(d.query)]);
    res.status(201).json({ id: rows[0].id });
  });

  r.post("/:id/seen", async (req, res) => {
    await db.query("UPDATE saved_searches SET last_checked_at = now() WHERE id = $1 AND user_id = $2", [parseId(req.params.id), req.user!.id]);
    res.status(204).end();
  });

  r.delete("/:id", async (req, res) => {
    await db.query("DELETE FROM saved_searches WHERE id = $1 AND user_id = $2", [parseId(req.params.id), req.user!.id]);
    res.status(204).end();
  });

  return r;
}

/** Admin queue of WhatsApp alerts to send (the team sends them from the admin page). */
export function alertsAdminRouter(db: Db) {
  const r = Router();
  r.use(requireAdmin);

  r.get("/", async (req, res) => {
    const sent = req.query.sent === "true";
    const { rows } = await db.query(
      `SELECT a.id, a.created_at, a.sent_at, a.kind, a.note, s.name AS search_name, s.phone, u.name AS user_name,
              p.id AS plot_id, p.title, p.village, p.size_sq_yd, (p.size_sq_yd::bigint * p.price_per_sq_yd)::float8 AS total_price
       FROM search_alerts a
       JOIN saved_searches s ON s.id = a.saved_search_id
       JOIN users u ON u.id = s.user_id
       JOIN plots p ON p.id = a.plot_id
       WHERE ${sent ? "a.sent_at IS NOT NULL" : "a.sent_at IS NULL"}
       ORDER BY a.created_at DESC LIMIT 200`);
    res.json(rows.map((x: any) => ({
      id: x.id, createdAt: x.created_at, sentAt: x.sent_at, kind: x.kind, note: x.note, searchName: x.search_name, phone: x.phone, userName: x.user_name,
      plot: { id: x.plot_id, title: x.title, village: x.village, sizeSqYd: x.size_sq_yd, totalPrice: x.total_price },
    })));
  });

  r.patch("/:id/sent", async (req, res) => {
    const { rows } = await db.query("UPDATE search_alerts SET sent_at = now() WHERE id = $1 RETURNING id", [parseId(req.params.id)]);
    if (rows.length === 0) throw new HttpError(404, "Alert not found");
    res.status(204).end();
  });

  return r;
}
