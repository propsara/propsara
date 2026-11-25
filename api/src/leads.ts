import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import type { Db } from "./db.js";
import type { Config } from "./config.js";
import { HttpError, parseId, requireAdmin, requireAuth } from "./http.js";
import { COLS, DOC_KEYS, cleanDocs, posters, toPlot } from "./plots.js";
import { queueAlerts, queuePriceDropAlerts } from "./alerts.js";
import { notifyUser } from "./push.js";
import { refreshApcrda, warmApcrda } from "./apcrda.js";
import { leadMail, type Mailer } from "./mail.js";

const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number").refine((s) => s.replace(/\D/g, "").length >= 10, "Enter a valid phone number");
// The person must agree to be contacted. The time of agreement is kept with the enquiry.
const consent = z.literal(true, { message: "Please agree to be contacted so we can reply" });
const enquiryInput = z.object({
  plotId: z.number().int().positive().optional(),
  name: z.string().trim().min(2).max(80),
  phone,
  message: z.string().trim().max(1000).default(""),
  consent,
});
const requirementInput = z.object({
  name: z.string().trim().min(2).max(80),
  phone,
  email: z.union([z.literal(""), z.string().trim().email().max(200)]).default(""),
  requirement: z.string().trim().min(5).max(1500),
  budgetMax: z.number().int().positive().nullable().default(null),
  consent,
});

/** Emails the sales team about a new lead. Never fails the request: the lead is already saved. */
async function notifyLead(cfg: Config, mailer: Mailer, kind: "enquiry" | "requirement", f: Parameters<typeof leadMail>[1], to = cfg.leadsEmail) {
  if (!to) return;
  try { await mailer.send({ to, ...leadMail(kind, f) }); }
  catch (e) { console.error(`Could not email the ${kind} (${mailer.name}):`, e instanceof Error ? e.message : e); }
}

export function leadsRouter(db: Db, cfg: Config, mailer: Mailer) {
  const r = Router();
  const limiter = cfg.rateLimit
    ? rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false })
    : (_q: any, _s: any, n: () => void) => n();

  r.post("/enquiries", limiter, async (req, res) => {
    const d = enquiryInput.parse(req.body);
    let plotLabel: string | undefined;
    // An enquiry about a plot goes to the dealer or owner who posted it. Team-added plots and general messages go to the SaraProps team.
    let seller: { email: string | null; verified: boolean } | null = null;
    let sellerId: number | null = null;
    if (d.plotId) {
      const row = (await db.query(
        `SELECT p.title, p.village, p.plot_code, p.availability, p.owner_id, u.role, u.email, u.email_verified
         FROM plots p LEFT JOIN users u ON u.id = p.owner_id WHERE p.id = $1 AND p.status = 'approved'`, [d.plotId])).rows[0];
      if (!row) throw new HttpError(404, "Plot not found");
      if (row.availability !== 'active') throw new HttpError(409, "This plot is no longer available");
      plotLabel = `${row.plot_code ? row.plot_code + " · " : ""}${row.title}, ${row.village}`;
      if (row.role && row.role !== "admin") { seller = { email: row.email, verified: !!row.email_verified }; sellerId = row.owner_id; }
    }
    // A written enquiry replaces the buyer's "viewed your number" lead for the same plot, so the seller sees one entry.
    if (d.plotId) await db.query("DELETE FROM enquiries WHERE plot_id = $1 AND source = 'view' AND right(regexp_replace(phone, '\\D', '', 'g'), 10) = right($2, 10)", [d.plotId, d.phone.replace(/\D/g, "")]);
    await db.query("INSERT INTO enquiries (plot_id, name, phone, message, consent_at) VALUES ($1,$2,$3,$4, now())", [d.plotId ?? null, d.name, d.phone, d.message]);
    // The seller always sees it in their account; they also get an email when they have a verified address.
    if (!seller) await notifyLead(cfg, mailer, "enquiry", { name: d.name, phone: d.phone, plot: plotLabel, text: d.message });
    else if (seller.email && seller.verified) await notifyLead(cfg, mailer, "enquiry", { name: d.name, phone: d.phone, plot: plotLabel, text: d.message, forSeller: true }, seller.email);
    if (sellerId != null) await notifyUser(db, cfg, sellerId, { title: "New enquiry on SaraProps", body: `${d.name} asked about ${plotLabel ?? "your plot"}`, url: "/account?tab=enquiries" });
    res.status(201).json({ ok: true });
  });

  // The dealer's or owner's own inbox: enquiries about the plots they posted.
  r.get("/my/enquiries", requireAuth, async (req, res) => {
    const { rows } = await db.query(
      `SELECT e.id, e.plot_id, p.title AS plot_title, e.name, e.phone, e.message, e.created_at, e.status, e.note, e.source
       FROM enquiries e JOIN plots p ON p.id = e.plot_id WHERE p.owner_id = $1 ORDER BY e.created_at DESC LIMIT 200`, [req.user!.id]);
    res.json(rows.map((x: any) => ({ id: x.id, plotId: x.plot_id, plotTitle: x.plot_title, name: x.name, phone: x.phone, message: x.message, createdAt: x.created_at, status: x.status, note: x.note, source: x.source })));
  });

  // Follow-up: where the enquiry stands and a private note. Only the seller who owns the plot can change it.
  r.patch("/my/enquiries/:id", requireAuth, async (req, res) => {
    const d = z.object({ status: z.enum(["new", "contacted", "visit", "closed"]).optional(), note: z.string().trim().max(1000).optional() }).parse(req.body);
    const { rows } = await db.query(
      `UPDATE enquiries e SET status = COALESCE($3, e.status), note = COALESCE($4, e.note), updated_at = now()
       FROM plots p WHERE e.id = $1 AND p.id = e.plot_id AND p.owner_id = $2 RETURNING e.id, e.status, e.note`,
      [parseId(req.params.id), req.user!.id, d.status ?? null, d.note ?? null]);
    if (!rows[0]) throw new HttpError(404, "Enquiry not found");
    res.json(rows[0]);
  });

  r.post("/requirements", limiter, async (req, res) => {
    const d = requirementInput.parse(req.body);
    await db.query(
      "INSERT INTO buyer_requirements (name, phone, email, requirement, budget_max, consent_at) VALUES ($1,$2,$3,$4,$5, now())",
      [d.name, d.phone, d.email, d.requirement, d.budgetMax]);
    await notifyLead(cfg, mailer, "requirement", { name: d.name, phone: d.phone, email: d.email, text: d.requirement, budget: d.budgetMax });
    res.status(201).json({ ok: true });
  });

  return r;
}

export function adminRouter(db: Db, cfg: Config) {
  const r = Router();
  r.use(requireAdmin);

  r.get("/stats", async (_req, res) => {
    const c = async (sql: string) => (await db.query<{ n: number }>(sql)).rows[0].n;
    res.json({
      pending: await c("SELECT count(*)::int AS n FROM plots WHERE status = 'pending'"),
      approved: await c("SELECT count(*)::int AS n FROM plots WHERE status = 'approved'"),
      users: await c("SELECT count(*)::int AS n FROM users"),
      enquiries: await c("SELECT count(*)::int AS n FROM enquiries"),
      requirements: await c("SELECT count(*)::int AS n FROM buyer_requirements"),
      alerts: await c("SELECT count(*)::int AS n FROM search_alerts WHERE sent_at IS NULL"),
      apcrdaPictures: await c("SELECT count(*)::int AS n FROM apcrda_snapshots WHERE octet_length(png) > 0"),
      apcrdaMegabytes: Math.round(((await db.query<{ b: number }>("SELECT coalesce(sum(octet_length(png)), 0)::float8 AS b FROM apcrda_snapshots")).rows[0].b / 1e6) * 10) / 10,
    });
  });

  r.get("/plots", async (req, res) => {
    const status = z.enum(["pending", "approved", "rejected"]).optional().parse(req.query.status);
    const { rows } = status
      ? await db.query(`SELECT ${COLS} FROM plots WHERE status = $1 ORDER BY created_at DESC`, [status])
      : await db.query(`SELECT ${COLS} FROM plots ORDER BY created_at DESC`);
    const who = await posters(db, rows.map((x: any) => x.owner_id));
    res.json(rows.map((x: any) => ({ ...toPlot(x), poster: x.owner_id != null ? who.get(x.owner_id) ?? null : null })));
  });

  r.patch("/plots/:id/status", async (req, res) => {
    const id = parseId(req.params.id);
    const d = z.object({ status: z.enum(["pending", "approved", "rejected"]), badge: z.string().trim().max(30).optional() }).parse(req.body);
    const prev = (await db.query("SELECT status FROM plots WHERE id = $1", [id])).rows[0];
    if (!prev) throw new HttpError(404, "Plot not found");
    const { rows } = await db.query(
      `UPDATE plots SET status = $2, badge = COALESCE($3, badge),
         approved_at = CASE WHEN $2 = 'approved' AND status <> 'approved' THEN now() WHEN $2 <> 'approved' THEN NULL ELSE approved_at END
       WHERE id = $1 RETURNING ${COLS}`, [id, d.status, d.badge ?? null]);
    if (d.status === "approved" && prev.status !== "approved") {
      await queueAlerts(db, id);
      await queuePriceDropAlerts(db, id); // a reduction made while it was waiting for review
      await warmApcrda(db, cfg, rows[0].plot_code); // ready before the first visitor arrives
    }
    res.json(toPlot(rows[0]));
  });

  // Fallback for when email is not set up yet, or a customer cannot receive it.
  r.get("/users", async (_req, res) => {
    const { rows } = await db.query("SELECT id, name, email, role, email_verified, phone, phone_verified, account_type, created_at FROM users ORDER BY created_at DESC LIMIT 200");
    res.json(rows.map((u: any) => ({ id: u.id, name: u.name, email: u.email, role: u.role, emailVerified: u.email_verified, phone: u.phone, phoneVerified: u.phone_verified, accountType: u.account_type, createdAt: u.created_at })));
  });

  r.patch("/users/:id/email-verified", async (req, res) => {
    const d = z.object({ verified: z.boolean() }).parse(req.body);
    const { rows } = await db.query("UPDATE users SET email_verified = $2 WHERE id = $1 AND role <> 'admin' RETURNING id", [parseId(req.params.id), d.verified]);
    if (!rows[0]) throw new HttpError(404, "User not found");
    res.status(204).end();
  });

  // People who tapped "Verify on WhatsApp": check the business inbox for a message with their code from their number.
  r.get("/phone-verifications", async (_req, res) => {
    const { rows } = await db.query(
      `SELECT v.user_id, u.name, u.phone, v.code, v.requested_at FROM phone_verifications v JOIN users u ON u.id = v.user_id
       WHERE v.expires_at > now() AND NOT u.phone_verified ORDER BY v.requested_at DESC LIMIT 100`);
    res.json(rows.map((x: any) => ({ userId: x.user_id, name: x.name, phone: x.phone, code: x.code, requestedAt: x.requested_at })));
  });

  // Set after the team has confirmed the number (a WhatsApp message with the code from that number, or a phone call) and confirmed it belongs to the person.
  r.patch("/users/:id/phone-verified", async (req, res) => {
    const d = z.object({ verified: z.boolean() }).parse(req.body);
    const { rows } = await db.query("UPDATE users SET phone_verified = $2 WHERE id = $1 AND role <> 'admin' AND phone <> '' RETURNING id", [parseId(req.params.id), d.verified]);
    if (!rows[0]) throw new HttpError(404, "User not found, or no phone number on file");
    if (d.verified) await db.query("DELETE FROM phone_verifications WHERE user_id = $1", [rows[0].id]);
    res.status(204).end();
  });

  // Forget what is stored for this plot's APCRDA record and fetch it again (use when APCRDA has changed its data).
  r.post("/plots/:id/apcrda-refresh", async (req, res) => {
    const id = parseId(req.params.id);
    const p = (await db.query("SELECT plot_code FROM plots WHERE id = $1", [id])).rows[0];
    if (!p) throw new HttpError(404, "Plot not found");
    if (!cfg.apcrdaLookup) throw new HttpError(503, "APCRDA plot lookup is not enabled");
    if (!p.plot_code) throw new HttpError(400, "This listing has no plot code");
    await refreshApcrda(db, cfg, p.plot_code);
    res.status(204).end();
  });

  // Verification is only ever set here, by an admin, after checking the seller's claims.
  r.patch("/plots/:id/verification", async (req, res) => {
    const id = parseId(req.params.id);
    const flags = z.object(Object.fromEntries(DOC_KEYS.map((k) => [k, z.boolean().optional()])));
    const d = z.object({ verifiedOwner: z.boolean().optional(), verifiedApproval: z.boolean().optional(), verifiedDocs: flags.optional() }).parse(req.body);
    const { rows } = await db.query(
      `UPDATE plots SET verified_owner = COALESCE($2, verified_owner), verified_approval = COALESCE($3, verified_approval),
         verified_docs = COALESCE($4::jsonb, verified_docs)
       WHERE id = $1 RETURNING ${COLS}`,
      [id, d.verifiedOwner ?? null, d.verifiedApproval ?? null, d.verifiedDocs ? JSON.stringify(cleanDocs(d.verifiedDocs)) : null]);
    if (!rows[0]) throw new HttpError(404, "Plot not found");
    res.json(toPlot(rows[0]));
  });

  r.get("/enquiries", async (_req, res) => {
    const { rows } = await db.query(
      `SELECT e.id, e.plot_id, p.title AS plot_title, e.name, e.phone, e.message, e.created_at
       FROM enquiries e LEFT JOIN plots p ON p.id = e.plot_id ORDER BY e.created_at DESC LIMIT 200`);
    res.json(rows.map((x: any) => ({ id: x.id, plotId: x.plot_id, plotTitle: x.plot_title, name: x.name, phone: x.phone, message: x.message, createdAt: x.created_at })));
  });

  r.get("/requirements", async (_req, res) => {
    const { rows } = await db.query("SELECT * FROM buyer_requirements ORDER BY created_at DESC LIMIT 200");
    res.json(rows.map((x: any) => ({ id: x.id, name: x.name, phone: x.phone, email: x.email, requirement: x.requirement, budgetMax: x.budget_max == null ? null : Number(x.budget_max), createdAt: x.created_at })));
  });

  return r;
}
