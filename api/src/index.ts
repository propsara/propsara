import type { NextFunction, Request, Response } from "express";
import express from "express";
import { boot } from "./bootstrap.js";

// Deployed entry (Vercel "express" service): a thin app that finishes database setup on the
// first request, then hands every request to the real app from createApp().
const app = express();
app.use((req: Request, res: Response, next: NextFunction) => {
  boot().then(({ app: inner }) => inner(req, res, next), next);
});
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error("Startup failed", err);
  res.status(500).json({ error: "Service unavailable" });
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
