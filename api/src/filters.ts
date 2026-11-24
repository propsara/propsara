import { z } from "zod";

export const TYPES = ["Residential", "Commercial"] as const;
export const FACINGS = ["East", "West", "North", "South", "North-East", "North-West", "South-East", "South-West"] as const;

/** Filters shared by the plot list and saved searches. */
export const filterFields = {
  type: z.enum(TYPES).optional(),
  village: z.string().max(60).optional(),
  facing: z.enum(FACINGS).optional(),
  minSize: z.coerce.number().int().min(0).optional(),
  maxSize: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  q: z.string().trim().max(80).optional(),
};
export const filterQuery = z.object(filterFields);
export type Filters = z.infer<typeof filterQuery> & { minLat?: number; maxLat?: number; minLng?: number; maxLng?: number };

/** Builds the WHERE conditions for approved plots matching the filters. */
export function buildWhere(q: Filters) {
  const conds = ["status = 'approved' AND availability = 'active'"];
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
  return { conds, params, add };
}

