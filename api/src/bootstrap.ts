import type { Express } from "express";
import { loadConfig, type Config } from "./config.js";
import { migrate, openDb } from "./db.js";
import { seed } from "./seed.js";
import { createApp } from "./app.js";

export interface Booted { app: Express; cfg: Config }

let cached: Promise<Booted> | undefined;

/** Opens the database, creates tables/admin once per process, and returns the Express app. */
export function boot(): Promise<Booted> {
  cached ??= (async () => {
    const cfg = loadConfig();
    const db = await openDb(cfg.databaseUrl, cfg.databaseUrl ? undefined : cfg.pgliteDir);
    await migrate(db);
    await seed(db, cfg);
    return { app: createApp(db, cfg), cfg };
  })().catch((e) => { cached = undefined; throw e; });
  return cached;
}
