import { boot } from "./bootstrap.js";

const { app, cfg } = await boot();
app.listen(cfg.port, () => {
  console.log(`SaraProps API on http://localhost:${cfg.port} (${cfg.databaseUrl ? "Postgres" : "embedded PGlite"})`);
});
