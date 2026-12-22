import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import type { Db } from "./db.js";
import type { Config } from "./config.js";
import { authMiddleware, errorHandler } from "./http.js";
import { authRouter } from "./auth.js";
import { plotsRouter } from "./plots.js";
import { adminRouter, leadsRouter } from "./leads.js";
import { alertsAdminRouter, savedSearchRouter } from "./alerts.js";
import { apcrdaAdminRouter, apcrdaRouter, type Background, type SyncTestOptions } from "./apcrda.js";
import { databaseAdminRouter } from "./database.js";
import { pushRouter } from "./push.js";
import { whatsappWebhook } from "./whatsapp.js";
import { apiLimiters, botGuard } from "./shield.js";
import { createMailer, type Mailer } from "./mail.js";

export function createApp(db: Db, cfg: Config, deps: { mailer?: Mailer; background?: Background; sync?: SyncTestOptions } = {}) {
  const app = express();
  app.set("trust proxy", 1); // behind Vercel/Vite proxy: needed for correct client IPs in rate limiting
  app.use(helmet());
  app.use(cors({ origin: cfg.corsOrigin.split(","), credentials: false }));
  app.use("/api/whatsapp/webhook", whatsappWebhook(db, cfg)); // needs the raw body, so it comes before the JSON parser
  app.use(express.json({ limit: "100kb" }));
  app.use("/api", (_req, res, next) => { res.setHeader("X-Robots-Tag", "noindex, noai, noimageai"); next(); });
  app.use("/api", botGuard(cfg));
  app.use("/api", apiLimiters(cfg).general);
  app.use(authMiddleware(cfg.jwtSecret));

  app.get("/api/health", (_req, res) => res.json({ ok: true }));

  // Slows password guessing, sign-up spam and floods of codes and emails. Asking who is signed in (GET /me) needs a
  // valid sign-in already, and the site asks on every page load, so only the general limit applies to it.
  const authLimiter = cfg.rateLimit
    ? rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
      skip: (req) => req.method === "GET" && req.path === "/me" })
    : (_q: any, _s: any, n: () => void) => n();
  const mailer = deps.mailer ?? createMailer(cfg);
  app.use("/api/auth", authLimiter, authRouter(db, cfg, mailer));
  const { detail } = apiLimiters(cfg);
  app.use(["/api/plots/:id", "/api/sellers"], detail);
  app.use("/api", plotsRouter(db, cfg));
  app.use("/api", leadsRouter(db, cfg, mailer));
  app.use("/api", pushRouter(db, cfg));
  app.use("/api/apcrda", apcrdaRouter(db, cfg));
  app.use("/api/saved-searches", savedSearchRouter(db));
  app.use("/api/admin/alerts", alertsAdminRouter(db));
  app.use("/api/admin/apcrda", apcrdaAdminRouter(db, cfg, { background: deps.background, sync: deps.sync }));
  app.use("/api/admin/database", databaseAdminRouter(db));
  app.use("/api/admin", adminRouter(db, cfg));

  app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));
  app.use(errorHandler);
  return app;
}
