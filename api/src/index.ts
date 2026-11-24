import type { NextFunction, Request, Response } from "express";
import express from "express";
import { boot } from "./bootstrap.js";
import { ConfigError } from "./config.js";

// Deployed entry (Vercel "express" service): a thin app that finishes database setup on the
// first request, then hands every request to the real app from createApp().
const app = express();
app.use((req: Request, res: Response, next: NextFunction) => {
  boot().then(({ app: inner }) => inner(req, res, next), next);
});
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Startup failed", err);
  // Safe diagnostics only: a missing setting's name, or a database/network error code. Never values.
  const reason = err instanceof ConfigError ? err.message : undefined;
  const code = typeof (err as { code?: unknown })?.code === "string" ? (err as { code: string }).code : undefined;
  res.status(500).json({ error: "Service unavailable", ...(reason && { reason }), ...(code && { code }) });
});
export default app;

// Local development (npm run dev) listens directly; Vercel provides the server itself.
if (!process.env.VERCEL) {
  boot().then(({ cfg }) => {
    app.listen(cfg.port, () => {
      console.log(`SaraProps API on http://localhost:${cfg.port} (${cfg.databaseUrl ? "Postgres" : "embedded PGlite"})`);
    });
  });
}
