import { createHmac, timingSafeEqual } from "node:crypto";
import express, { Router } from "express";
import { z } from "zod";
import type { Db } from "./db.js";
import type { Config } from "./config.js";

const payload = z.object({
  entry: z.array(z.object({
    changes: z.array(z.object({
      value: z.object({
        messages: z.array(z.object({ from: z.string(), text: z.object({ body: z.string() }).optional() })).optional(),
      }),
    })),
  })),
});

/**
 * Handles messages WhatsApp delivers to our business number. A message that contains a live verification
 * code AND comes from the phone number on that account marks the number verified. Returns how many were verified.
 */
export async function processInbound(db: Db, body: unknown): Promise<number> {
  const parsed = payload.safeParse(body);
  if (!parsed.success) return 0;
  let verified = 0;
  for (const e of parsed.data.entry) for (const c of e.changes) for (const m of c.value.messages ?? []) {
    const from = m.from.replace(/\D/g, "");
    const codes = m.text?.body.toUpperCase().match(/\b[A-HJ-NP-Z2-9]{8}\b/g) ?? [];
    for (const code of codes) {
      const { rows } = await db.query(
        `UPDATE users SET phone_verified = true FROM phone_verifications v
         WHERE v.code = $1 AND v.user_id = users.id AND v.expires_at > now() AND v.phone = users.phone AND users.phone = $2
         RETURNING users.id`, [code, from]);
      if (rows[0]) {
        await db.query("DELETE FROM phone_verifications WHERE user_id = $1", [rows[0].id]);
        verified++;
      }
    }
  }
  return verified;
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Mounted before the JSON parser: the signature is computed over the raw request body. */
export function whatsappWebhook(db: Db, cfg: Config) {
  const r = Router();

  // WhatsApp calls this once when you register the webhook, to check you own it.
  r.get("/", (req, res) => {
    if (!cfg.whatsappVerifyToken) return void res.sendStatus(404);
    if (req.query["hub.mode"] === "subscribe" && safeEqual(String(req.query["hub.verify_token"] ?? ""), cfg.whatsappVerifyToken)) {
      return void res.status(200).type("text/plain").send(String(req.query["hub.challenge"] ?? ""));
    }
    res.sendStatus(403);
  });

  r.post("/", express.raw({ type: "*/*", limit: "1mb" }), async (req, res) => {
    if (!cfg.whatsappAppSecret) return void res.sendStatus(404);
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const expected = "sha256=" + createHmac("sha256", cfg.whatsappAppSecret).update(raw).digest("hex");
    if (!safeEqual(String(req.get("x-hub-signature-256") ?? ""), expected)) return void res.sendStatus(403);
    let body: unknown;
    try { body = JSON.parse(raw.toString("utf8")); } catch { return void res.sendStatus(400); }
    await processInbound(db, body);
    res.sendStatus(200); // always acknowledge, so WhatsApp does not keep retrying
  });

  return r;
}
