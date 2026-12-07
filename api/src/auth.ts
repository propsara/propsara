import { createHash, randomBytes, randomInt } from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Db } from "./db.js";
import type { Config } from "./config.js";
import { HttpError, requireAuth, signToken } from "./http.js";
import { verificationMail, type Mailer } from "./mail.js";
import { normalizePhone, phoneField } from "./phone.js";

const registerInput = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.union([z.literal(""), z.string().trim().toLowerCase().email().max(200)]).optional().transform(v => v || null),
  password: z.string().min(8).max(100),
  phone: phoneField,
  accountType: z.enum(["dealer", "owner"]).default("dealer"),
});
// "login" is a mobile number or an email address (admins sign in with email). "email" is still accepted for older clients.
const loginInput = z.object({ login: z.string().trim().min(1).max(200).optional(), email: z.string().trim().max(200).optional(), password: z.string().min(1).max(100) })
  .refine(d => d.login || d.email, { message: "Enter your mobile number" });

const publicUser = (u: any) => ({ id: u.id, name: u.name, email: u.email ?? "", role: u.role, emailVerified: !!u.email_verified, phone: u.phone ?? "", phoneVerified: !!u.phone_verified, accountType: u.account_type === "owner" ? "owner" : "dealer" });

const TOKEN_HOURS = 24;
const RESEND_AFTER_SECONDS = 60;
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** Emails a verification link. Returns whether it was sent; never throws, so sign-up still works if email is down. */
export async function sendVerification(db: Db, cfg: Config, mailer: Mailer, user: { id: number; name: string; email: string }): Promise<boolean> {
  if (!user.email) return false;
  if (!cfg.appUrl) { console.warn("APP_URL is not set, so verification emails cannot be sent"); return false; }
  // Only the newest link works. Only a hash of the token is stored.
  const token = randomBytes(32).toString("hex");
  await db.query("DELETE FROM email_tokens WHERE user_id = $1 AND purpose = 'verify'", [user.id]);
  await db.query(
    `INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES ($1, $2, 'verify', now() + interval '${TOKEN_HOURS} hours')`,
    [hashToken(token), user.id]);
  try {
    await mailer.send({ to: user.email, ...verificationMail(user.name, `${cfg.appUrl}/verify-email?token=${token}`) });
    return true;
  } catch (e) {
    console.error(`Could not send verification email (${mailer.name}):`, e instanceof Error ? e.message : e);
    return false;
  }
}

const WA_CODE_MINUTES = 30;
const WA_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I, easy to read back

export function authRouter(db: Db, cfg: Config, mailer: Mailer) {
  const r = Router();

  r.post("/register", async (req, res) => {
    const d = registerInput.parse(req.body);
    const hash = await bcrypt.hash(d.password, 10);
    if ((await db.query("SELECT 1 FROM users WHERE phone = $1", [d.phone])).rows[0]) throw new HttpError(409, "An account with this mobile number already exists. Try signing in.");
    let rows: any[];
    try {
      rows = (await db.query(
        "INSERT INTO users (email, name, password_hash, phone, account_type) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id, name, email, role, email_verified, phone, phone_verified, account_type",
        [d.email, d.name, hash, d.phone, d.accountType])).rows;
    } catch { rows = []; }
    if (!rows[0]) throw new HttpError(409, "An account with this mobile number or email already exists");
    const emailSent = d.email ? await sendVerification(db, cfg, mailer, rows[0]) : false;
    res.status(201).json({ token: signToken(rows[0], cfg.jwtSecret), user: publicUser(rows[0]), emailSent });
  });

  r.post("/login", async (req, res) => {
    const d = loginInput.parse(req.body);
    const id = d.login ?? d.email ?? "";
    const phone = id.includes("@") ? null : normalizePhone(id);
    const u = (await (phone
      ? db.query("SELECT * FROM users WHERE phone = $1", [phone])
      : db.query("SELECT * FROM users WHERE email = $1", [id.toLowerCase()]))).rows[0];
    const ok = u && (await bcrypt.compare(d.password, u.password_hash));
    if (!ok) throw new HttpError(401, "Incorrect mobile number or password");
    res.json({ token: signToken(u, cfg.jwtSecret), user: publicUser(u) });
  });

  r.get("/me", requireAuth, async (req, res) => {
    const u = (await db.query("SELECT id, name, email, role, email_verified, phone, phone_verified, account_type FROM users WHERE id = $1", [req.user!.id])).rows[0];
    if (!u) throw new HttpError(401, "Account no longer exists");
    res.json(publicUser(u));
  });

  // Change the optional email (or add a phone number to an old account that has none). A set phone number can't be changed.
  r.patch("/me", requireAuth, async (req, res) => {
    const d = z.object({ phone: phoneField.optional(), email: registerInput.shape.email, accountType: z.enum(["dealer", "owner"]).optional() }).parse(req.body);
    const me = (await db.query("SELECT phone, email FROM users WHERE id = $1", [req.user!.id])).rows[0];
    if (!me) throw new HttpError(401, "Account no longer exists");
    const phone = d.phone ?? me.phone;
    if (me.phone && phone !== me.phone) throw new HttpError(403, "Your mobile number can't be changed. Contact us if it needs updating.");
    const email = "email" in req.body ? d.email : me.email;
    if (phone !== me.phone && (await db.query("SELECT 1 FROM users WHERE phone = $1 AND id <> $2", [phone, req.user!.id])).rows[0]) throw new HttpError(409, "Another account already uses this mobile number");
    if (email && email !== me.email && (await db.query("SELECT 1 FROM users WHERE email = $1 AND id <> $2", [email, req.user!.id])).rows[0]) throw new HttpError(409, "Another account already uses this email");
    await db.query("DELETE FROM phone_verifications WHERE user_id = $1 AND phone <> $2", [req.user!.id, phone]); // a pending code for the old number stops working
    const { rows } = await db.query(
      `UPDATE users SET phone = $2, email = $3,
         phone_verified = CASE WHEN phone = $2 THEN phone_verified ELSE false END,
         email_verified = CASE WHEN email IS NOT DISTINCT FROM $3 THEN email_verified ELSE false END,
         account_type = COALESCE($4, account_type) WHERE id = $1
       RETURNING id, name, email, role, email_verified, phone, phone_verified, account_type`, [req.user!.id, phone, email, d.accountType ?? null]);
    if (email && email !== me.email) await sendVerification(db, cfg, mailer, rows[0]);
    res.json(publicUser(rows[0]));
  });

  // Permanently deletes the signed-in account and the personal data tied to it: their listings (with photos,
  // price history and alerts), the enquiries they sent or received, requirements filed with their number or email,
  // and their saved searches and notification settings. One statement, so it all goes or none of it does.
  // The password is asked for again so a stolen sign-in can't erase an account. Admins are not deletable here.
  r.delete("/me", requireAuth, async (req, res) => {
    const d = z.object({ password: z.string().min(1).max(100) }).parse(req.body);
    const u = (await db.query("SELECT id, role, phone, email, password_hash FROM users WHERE id = $1", [req.user!.id])).rows[0];
    if (!u) throw new HttpError(401, "Account no longer exists");
    if (u.role === "admin") throw new HttpError(403, "Admin accounts can't be deleted here. Ask another admin.");
    if (!(await bcrypt.compare(d.password, u.password_hash))) throw new HttpError(401, "Incorrect password");
    // Leads are saved with the number as typed (no country code), so match on the last 10 digits.
    await db.query(
      `WITH owned AS (SELECT id FROM plots WHERE owner_id = $1),
            gone_enquiries AS (DELETE FROM enquiries WHERE user_id = $1 OR plot_id IN (SELECT id FROM owned)
                                 OR (length($2) >= 10 AND right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = right($2, 10))),
            gone_requirements AS (DELETE FROM buyer_requirements
                                    WHERE (length($2) >= 10 AND right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = right($2, 10))
                                       OR ($3 <> '' AND lower(email) = lower($3))),
            gone_views AS (DELETE FROM contact_views WHERE seller_id = $1),
            gone_plots AS (DELETE FROM plots WHERE owner_id = $1)
       DELETE FROM users WHERE id = $1`,
      [u.id, String(u.phone ?? "").replace(/\D/g, ""), u.email ?? ""]);
    res.status(204).end();
  });

  // --- Phone verification on WhatsApp ---
  // The user sends this code from their own WhatsApp to our business number. WhatsApp shows the sender's real
  // number, so a matching message proves they control it. The webhook (or our team) then marks it verified.
  r.post("/phone/whatsapp-code", requireAuth, async (req, res) => {
    if (!cfg.whatsappNumber) throw new HttpError(503, "WhatsApp verification is not set up yet. Our team will verify your number.");
    const u = (await db.query("SELECT id, phone, phone_verified FROM users WHERE id = $1", [req.user!.id])).rows[0];
    if (!u) throw new HttpError(401, "Account no longer exists");
    if (!u.phone) throw new HttpError(400, "Add your phone number first");
    if (u.phone_verified) throw new HttpError(400, "Your phone number is already verified");

    let row = (await db.query(
      "SELECT code, expires_at FROM phone_verifications WHERE user_id = $1 AND phone = $2 AND expires_at > now()", [u.id, u.phone])).rows[0];
    if (!row) {
      for (let attempt = 0; attempt < 5 && !row; attempt++) {
        const code = Array.from({ length: 8 }, () => WA_ALPHABET[randomInt(WA_ALPHABET.length)]).join("");
        try {
          row = (await db.query(
            `INSERT INTO phone_verifications (user_id, phone, code, expires_at) VALUES ($1, $2, $3, now() + interval '${WA_CODE_MINUTES} minutes')
             ON CONFLICT (user_id) DO UPDATE SET phone = EXCLUDED.phone, code = EXCLUDED.code, expires_at = EXCLUDED.expires_at, requested_at = now()
             RETURNING code, expires_at`, [u.id, u.phone, code])).rows[0];
        } catch { /* the code collided with another user's; try another */ }
      }
      if (!row) throw new HttpError(503, "Could not create a code. Please try again.");
    }
    const text = `Verify my PropSara phone. Code: ${row.code}`;
    res.json({ code: row.code, expiresAt: row.expires_at, link: `https://wa.me/${cfg.whatsappNumber}?text=${encodeURIComponent(text)}` });
  });

  // Opened from the link in the email. The token itself is the proof, so no sign-in is needed.
  r.post("/verify-email", async (req, res) => {
    const { token } = z.object({ token: z.string().min(20).max(200) }).parse(req.body);
    const row = (await db.query(
      "SELECT user_id FROM email_tokens WHERE token_hash = $1 AND purpose = 'verify' AND expires_at > now()", [hashToken(token)])).rows[0];
    if (!row) throw new HttpError(400, "This link is invalid or has expired. Sign in and ask for a new one.");
    await db.query("UPDATE users SET email_verified = true WHERE id = $1", [row.user_id]);
    await db.query("DELETE FROM email_tokens WHERE user_id = $1", [row.user_id]);
    const u = (await db.query("SELECT id, name, email, role, email_verified, phone, phone_verified, account_type FROM users WHERE id = $1", [row.user_id])).rows[0];
    res.json({ user: publicUser(u) });
  });

  r.post("/resend-verification", requireAuth, async (req, res) => {
    const u = (await db.query("SELECT id, name, email, email_verified FROM users WHERE id = $1", [req.user!.id])).rows[0];
    if (!u) throw new HttpError(401, "Account no longer exists");
    if (!u.email) throw new HttpError(400, "Add an email address first");
    if (u.email_verified) throw new HttpError(400, "Your email is already verified");
    const recent = (await db.query(
      `SELECT 1 FROM email_tokens WHERE user_id = $1 AND purpose = 'verify' AND created_at > now() - interval '${RESEND_AFTER_SECONDS} seconds'`, [u.id])).rows.length;
    if (recent) throw new HttpError(429, "Please wait a minute before asking for another email.");
    if (!(await sendVerification(db, cfg, mailer, u))) throw new HttpError(503, "We could not send the email right now. Please try again later.");
    res.status(204).end();
  });

  return r;
}
