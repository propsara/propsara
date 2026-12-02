import { z } from "zod";

export const TYPES = ["Residential", "Commercial"] as const;
/** The sides a plot can face: one, a corner, roads on opposite sides, or three or four sides. Sides are always written North, South, East, West in that order. */
export const FACINGS = [
  "East", "West", "North", "South",
  "North-East", "North-West", "South-East", "South-West", "North-South", "East-West",
  "North-South-East", "North-South-West", "North-East-West", "South-East-West",
  "North-South-East-West",
] as [string, ...string[]];

const SIDE_ORDER = ["North", "South", "East", "West"];
const SIDE_ALIASES: Record<string, string> = { N: "North", S: "South", E: "East", W: "West", EST: "East" };

/** "EAST-SOUTH", "w/s" or "East, North, South" as one of FACINGS ("South-East", "South-West", "North-South-East"), or null. */
export function normalizeFacing(raw: string): string | null {
  const parts = raw.trim().split(/[^A-Za-z]+/).filter(Boolean);
  if (!parts.length) return null;
  const sides = new Set<string>();
  for (const part of parts) {
    const word = part.toUpperCase();
    const side = SIDE_ALIASES[word] ?? SIDE_ORDER.find((d) => d.toUpperCase() === word);
    if (!side) return null;
    sides.add(side);
  }
  const facing = SIDE_ORDER.filter((d) => sides.has(d)).join("-");
  return FACINGS.includes(facing) ? facing : null;
}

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

