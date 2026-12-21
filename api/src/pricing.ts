import type { Db, Tx } from "./db.js";

/** A plot is compared with the median price per sq.yd of listings like it, once there are enough of them. */
export const MIN_COMPS = 5;
const NEAR_PCT = 10;
const DROP_DAYS = 30;

export interface FairPrice {
  basis: string;
  medianPerSqYd: number;
  diffPct: number;
  label: "below" | "near" | "above";
  comps: number;
}
export interface PriceDrop { historyId: number; fromPerSqYd: number; toPerSqYd: number; pct: number; changedAt: string }

/**
 * How each plot's price per sq.yd compares with the median of approved listings in the same village and
 * type. If that group is too small, the whole village is used; if that is too small too, there is no comparison.
 */
export async function fairPrices(db: Db, plots: { id: number; village: string; type: string; pricePerSqYd: number }[]): Promise<Map<number, FairPrice | null>> {
  const out = new Map<number, FairPrice | null>();
  const villages = [...new Set(plots.map((p) => p.village))];
  if (!villages.length) return out;
  const marks = villages.map((_, i) => `$${i + 1}`).join(",");
  const { rows } = await db.query<{ village: string; type: string | null; n: number; median: number }>(
    `SELECT village, type, count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY price_per_sq_yd)::float8 AS median
     FROM plots WHERE status = 'approved' AND availability = 'active' AND village IN (${marks}) GROUP BY GROUPING SETS ((village, type), (village))`, villages);
  const group = new Map(rows.map((r) => [`${r.village}|${r.type ?? ""}`, r]));
  for (const p of plots) {
    const byType = group.get(`${p.village}|${p.type}`);
    const byVillage = group.get(`${p.village}|`);
    const g = byType && byType.n >= MIN_COMPS ? { ...byType, basis: `${p.type.toLowerCase()} plots in ${p.village}` }
      : byVillage && byVillage.n >= MIN_COMPS ? { ...byVillage, basis: `plots in ${p.village}` } : null;
    if (!g) { out.set(p.id, null); continue; }
    const diffPct = Math.round((p.pricePerSqYd / g.median - 1) * 100);
    out.set(p.id, {
      basis: g.basis, medianPerSqYd: Math.round(g.median), diffPct, comps: g.n,
      label: diffPct <= -NEAR_PCT ? "below" : diffPct >= NEAR_PCT ? "above" : "near",
    });
  }
  return out;
}

/** The latest price change of each plot, when it was a reduction made in the last 30 days. */
export async function priceDrops(db: Db, ids: number[]): Promise<Map<number, PriceDrop>> {
  const out = new Map<number, PriceDrop>();
  if (!ids.length) return out;
  const marks = ids.map((_, i) => `$${i + 1}`).join(",");
  const { rows } = await db.query<{ id: number; plot_id: number; prev: number; price_per_sq_yd: number; recorded_at: string }>(
    `WITH h AS (
       SELECT id, plot_id, price_per_sq_yd, recorded_at,
              LAG(price_per_sq_yd) OVER (PARTITION BY plot_id ORDER BY recorded_at, id) AS prev
       FROM plot_price_history WHERE plot_id IN (${marks}))
     SELECT DISTINCT ON (plot_id) id, plot_id, prev, price_per_sq_yd, recorded_at FROM h
     WHERE prev IS NOT NULL AND prev <> price_per_sq_yd ORDER BY plot_id, recorded_at DESC, id DESC`, ids);
  for (const r of rows) {
    if (r.price_per_sq_yd < r.prev && Date.now() - new Date(r.recorded_at).getTime() < DROP_DAYS * 86400000) {
      out.set(r.plot_id, {
        historyId: r.id, fromPerSqYd: r.prev, toPerSqYd: r.price_per_sq_yd,
        pct: Math.round((1 - r.price_per_sq_yd / r.prev) * 100), changedAt: r.recorded_at,
      });
    }
  }
  return out;
}

export async function priceHistory(db: Db, plotId: number) {
  const { rows } = await db.query<{ price_per_sq_yd: number; size_sq_yd: number; recorded_at: string }>(
    "SELECT price_per_sq_yd, size_sq_yd, recorded_at FROM plot_price_history WHERE plot_id = $1 ORDER BY recorded_at, id", [plotId]);
  return rows.map((r) => ({ pricePerSqYd: r.price_per_sq_yd, sizeSqYd: r.size_sq_yd, totalPrice: r.price_per_sq_yd * r.size_sq_yd, at: r.recorded_at }));
}

export async function recordPrice(db: Tx, plotId: number, pricePerSqYd: number, sizeSqYd: number) {
  await db.query("INSERT INTO plot_price_history (plot_id, price_per_sq_yd, size_sq_yd) VALUES ($1,$2,$3)", [plotId, pricePerSqYd, sizeSqYd]);
}
