import type { Express } from "express";
import { loadConfig, type Config } from "./config.js";
import { openDb } from "./db.js";
import { migrate, missingNote } from "./migrations.js";
import { seed } from "./seed.js";
import { createApp } from "./app.js";

export interface Booted { app: Express; cfg: Config }

let cached: Promise<Booted> | undefined;

/**
 * Opens the database, seeds the admin once per process, and returns the Express app.
 * Only the local embedded database is migrated here (R3.4). A real database is migrated by the production build, never
 * at start-up (spec 2026-12-17-schema-migrations, R3.1, R3.3).
 */
export function boot(): Promise<Booted> {
  cached ??= (async () => {
    const cfg = loadConfig();
    const db = await openDb(cfg.databaseUrl, cfg.databaseUrl ? undefined : cfg.pgliteDir);
    if (!cfg.databaseUrl) {
      const { applied, missing } = await migrate(db, { embedded: true });
      if (applied.length) console.log(`Applied migrations to the local database: ${applied.join(", ")}`);
      if (missing.length) console.log(missingNote(missing));
    }
    await seed(db, cfg);
    return { app: createApp(db, cfg), cfg };
  })().catch((e) => { cached = undefined; throw e; });
  return cached;
}
