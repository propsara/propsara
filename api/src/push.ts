import { Router } from "express";
import { sendNotification } from "web-push";
import { z } from "zod";
import type { Db } from "./db.js";
import type { Config } from "./config.js";
import { requireAuth } from "./http.js";

const enabled = (cfg: Config) => !!(cfg.vapidPublicKey && cfg.vapidPrivateKey);

/** Sends a browser notification to every browser the user has allowed. Never throws: push is a bonus, the enquiry is already saved. */
export async function notifyUser(db: Db, cfg: Config, userId: number, payload: { title: string; body: string; url: string }): Promise<void> {
  if (!enabled(cfg)) return;
  try {
    const subs = (await db.query("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1", [userId])).rows as any[];
    for (const s of subs) {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload),
          { vapidDetails: { subject: cfg.vapidSubject ?? "mailto:info@propsara.com", publicKey: cfg.vapidPublicKey!, privateKey: cfg.vapidPrivateKey! }, TTL: 86400 });
      } catch (e: any) {
        // The browser says the subscription is gone (404/410): forget it.
        if (e?.statusCode === 404 || e?.statusCode === 410) await db.query("DELETE FROM push_subscriptions WHERE endpoint = $1", [s.endpoint]);
      }
    }
  } catch { /* ignore */ }
}

export function pushRouter(db: Db, cfg: Config) {
  const r = Router();
  r.get("/push/key", (_req, res) => res.json({ enabled: enabled(cfg), key: enabled(cfg) ? cfg.vapidPublicKey : null }));

  const sub = z.object({ endpoint: z.url().max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) });
  r.post("/push/subscribe", requireAuth, async (req, res) => {
    const s = sub.parse(req.body);
    await db.query(
      `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES ($1,$2,$3,$4)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
      [s.endpoint, req.user!.id, s.keys.p256dh, s.keys.auth]);
    res.status(204).end();
  });
  r.post("/push/unsubscribe", requireAuth, async (req, res) => {
    const { endpoint } = z.object({ endpoint: z.string().max(1000) }).parse(req.body);
    await db.query("DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2", [endpoint, req.user!.id]);
    res.status(204).end();
  });
  return r;
}
