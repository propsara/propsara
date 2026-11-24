import { loadConfig } from "./config.js";
import { migrate, openDb } from "./db.js";
import { seed } from "./seed.js";
import { createApp } from "./app.js";

const cfg = loadConfig();
const db = await openDb(cfg.databaseUrl, cfg.databaseUrl ? undefined : cfg.pgliteDir);
await migrate(db);
await seed(db, cfg);

createApp(db, cfg).listen(cfg.port, () => {
  console.log(`SaraProps API on http://localhost:${cfg.port} (${cfg.databaseUrl ? "Postgres" : "embedded PGlite"})`);
});
