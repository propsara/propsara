/**
 * The endpoints behind the admin System page (spec 2026-12-22-admin-system-page). They are resources, one per kind
 * of thing, not one per screen (D8, CLAUDE.md): the Admin page's notices read the same ones.
 *
 *   GET  /api/admin/apcrda                        the copy and its stored pictures
 *   GET  /api/admin/apcrda/runs?limit=10          sync runs, newest first
 *   POST /api/admin/apcrda/runs                   start a sync; it carries on after the response
 *   GET  /api/admin/database/migrations           which migrations the database has, against this code's
 *   GET  /api/admin/database/schema-differences   the database's tables against schema.ts (slow: on request only)
 */
import { Router, type NextFunction, type Request, type Response } from "express";
import { waitUntil } from "@vercel/functions";
import { z } from "zod";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { HttpError, requireAdmin } from "./http.js";
import { forgetCopy } from "./apcrda.js";
import { currentCopy } from "./lpsStore.js";
import { DEFAULT_ROOT, STALE_MINUTES, SyncBusy, SyncError, checkRoot, startRun, syncLps, type SyncOptions } from "./lpsSync.js";
import { migrations as codeMigrations, schema } from "./schema.js";
import { compareSchemas, describeSchema } from "./schemaDescribe.js";

/** Keeps work going after the response. On Vercel that is waitUntil; elsewhere the promise just runs (D2). */
export type Background = (work: Promise<unknown>) => void;
const onVercel: Background = (work) => { waitUntil(work); };

/** Only tests change these: a fake APCRDA on localhost, no pauses. */
export type SyncTestOptions = Pick<SyncOptions, "allowedHosts" | "delayMs" | "retryBaseMs">;

export const MISSING_MIGRATIONS = "The database is missing migrations this version needs. They are applied when main is deployed.";

export type RunOutcome = "updated" | "failed" | "stopped" | "running";
export interface RunView {
  id: number; startedAt: string; finishedAt: string | null; seconds: number | null; outcome: RunOutcome;
  plots: number | null; startedFrom: string; startedBy: string | null; error: string | null;
}

// ---------- the database's migrations (R3) ----------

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

// ---------- the APCRDA copy and its runs (R2) ----------

export async function listRuns(db: Db, limit: number): Promise<RunView[]> {
  const rows = (await db.query<{
    id: number; started_at: Date; finished_at: Date | null; ok: boolean; error: string | null; error_kind: string | null;
    started_from: string; plots: string | null; started_by: string | null; stale: boolean;
  }>(
    `SELECT s.id, s.started_at, s.finished_at, s.ok, s.error, s.error_kind, s.started_from, s.counts->>'plots' AS plots,
            u.name AS started_by, (s.finished_at IS NULL AND s.started_at < now() - make_interval(mins => $1::int)) AS stale
     FROM lps_sync s LEFT JOIN users u ON u.id = s.started_by
     ORDER BY s.id DESC LIMIT $2`, [STALE_MINUTES, limit])).rows;
  return rows.map((r) => {
    const outcome: RunOutcome = r.ok ? "updated"
      : !r.finished_at ? (r.stale ? "stopped" : "running") // R2.5: long unfinished means the function running it is gone
        : r.error_kind === "stopped" ? "stopped" : "failed";
    const started = new Date(r.started_at);
    return {
      id: r.id,
      startedAt: started.toISOString(),
      finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null,
      seconds: r.finished_at ? Math.round((new Date(r.finished_at).getTime() - started.getTime()) / 1000) : null,
      outcome,
      plots: r.ok && r.plots != null ? Number(r.plots) : null,
      startedFrom: r.started_from,
      startedBy: r.started_by,
      error: outcome === "stopped" && !r.finished_at ? "Stopped before it finished." : r.error,
    };
  });
}

/** A missing table or column means the database is behind this code (R2.11): say that, not "Internal server error". */
function behindIsUnavailable(err: unknown, _req: Request, _res: Response, next: NextFunction) {
  const code = (err as { code?: string } | null)?.code;
  next(code === "42P01" || code === "42703" ? new HttpError(503, MISSING_MIGRATIONS) : err);
}

export function apcrdaAdminRouter(db: Db, cfg: Config, deps: { background?: Background; sync?: SyncTestOptions } = {}) {
  const background = deps.background ?? onVercel;
  const r = Router();
  r.use(requireAdmin);

  r.get("/", async (_req, res) => {
    const copy = await currentCopy(db); // not the copy cache: a finished run shows at once on any instance
    const pics = (await db.query<{ n: number; b: number }>(
      "SELECT count(*)::int AS n, coalesce(sum(octet_length(png)), 0)::float8 AS b FROM lps_pictures")).rows[0];
    res.json({
      copy: copy ? { copiedAt: copy.finishedAt, plots: copy.counts.plots, codes: copy.counts.codes } : null,
      pictures: { count: pics.n, megabytes: Math.round((pics.b / 1e6) * 10) / 10 }, // R2.10
    });
  });

  const runsQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) });
  r.get("/runs", async (req, res) => {
    const { limit } = runsQuery.parse(req.query);
    res.json(await listRuns(db, limit));
  });

  // Starting an update creates a run (D8). It answers at once; the sync carries on after the response (R2.2, D2).
  r.post("/runs", async (req, res) => {
    if ((await migrationsState(db)).missing.length) throw new HttpError(409, MISSING_MIGRATIONS); // R2.11
    let root: string;
    try { root = checkRoot(cfg.apcrdaGisRoot ?? DEFAULT_ROOT, deps.sync?.allowedHosts); } // before the run is recorded, so a bad setting leaves no run behind
    catch (e) { throw new HttpError(500, (e as Error).message); }
    let runId: number;
    try { runId = await startRun(db, { source: root, startedFrom: "admin", startedBy: req.user!.id }); }
    catch (e) { if (e instanceof SyncBusy) throw new HttpError(409, e.message); throw e; } // R2.3
    const tag = `[APCRDA sync ${runId}]`;
    background(
      syncLps(db, { ...deps.sync, root, runId, log: (line) => console.log(`${tag} ${line}`) })
        .catch((e) => console.error(tag, e instanceof SyncError ? e.message : e)) // recorded in the run row by syncLps
        .finally(() => forgetCopy(db)));
    res.status(202).json({ id: runId });
  });

  r.use(behindIsUnavailable);
  return r;
}
