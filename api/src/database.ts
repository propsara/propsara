/**
 * The database's state, for admins (spec 2026-12-22-admin-system-page, R3). It only reads.
 *
 *   GET /api/admin/database/migrations           which migrations the database has, against this code's
 *   GET /api/admin/database/schema-differences   the database's tables against schema.ts (slow: on request only)
 */
import { Router, type NextFunction, type Request, type Response } from "express";
import type { Db } from "./db.js";
import { HttpError, requireAdmin } from "./http.js";
import { migrations as codeMigrations, schema } from "./schema.js";
import { compareSchemas, describeSchema } from "./schemaDescribe.js";

export const MISSING_MIGRATIONS = "The database is missing migrations this version needs. They are applied when main is deployed.";

export interface MigrationsView { applied: number; latest: { name: string; appliedAt: string } | null; missing: string[]; unknown: string[] }

export async function migrationsState(db: Db): Promise<MigrationsView> {
  const expected: readonly string[] = codeMigrations;
  // Before the first migration there is no table to read: then everything is missing.
  const exists = (await db.query<{ t: string | null }>("SELECT to_regclass('schema_migrations')::text AS t")).rows[0].t;
  const rows = exists
    ? (await db.query<{ name: string; applied_at: Date }>("SELECT name, applied_at FROM schema_migrations ORDER BY name")).rows
    : [];
  const applied = new Set(rows.map((r) => r.name));
  const last = rows.at(-1);
  return {
    applied: rows.length,
    latest: last ? { name: last.name, appliedAt: new Date(last.applied_at).toISOString() } : null,
    missing: expected.filter((n) => !applied.has(n)),
    unknown: rows.map((r) => r.name).filter((n) => !expected.includes(n)),
  };
}

/**
 * Error middleware for a router whose tables a recent migration changed: a missing table or column means the database
 * is behind this code (R2.11), so say that, not "Internal server error".
 */
export function behindIsUnavailable(err: unknown, _req: Request, _res: Response, next: NextFunction) {
  const code = (err as { code?: string } | null)?.code;
  next(code === "42P01" || code === "42703" ? new HttpError(503, MISSING_MIGRATIONS) : err);
}

export function databaseAdminRouter(db: Db) {
  const r = Router();
  r.use(requireAdmin);
  r.get("/migrations", async (_req, res) => { res.json(await migrationsState(db)); });
  // About three queries per table, so only when asked (D7). It only reads (R3.3).
  r.get("/schema-differences", async (_req, res) => {
    res.json({ differences: compareSchemas(schema, await describeSchema(db), "the database") });
  });
  return r;
}
