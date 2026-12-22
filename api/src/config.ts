import "dotenv/config";
import { randomBytes } from "node:crypto";

const prod = process.env.NODE_ENV === "production";

/** A missing or invalid setting. The message names the setting, never its value, so it is safe to show. */
export class ConfigError extends Error {}

function jwtSecret(): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (prod) throw new ConfigError("JWT_SECRET is required in production");
  console.warn("JWT_SECRET not set: using a random secret (tokens reset on restart)");
  return randomBytes(32).toString("hex");
}

export interface Config {
  port: number;
  jwtSecret: string;
  corsOrigin: string;
  databaseUrl?: string;
  pgliteDir: string;
  adminEmail?: string;
  adminPassword?: string;
  rateLimit: boolean;
  seedSamples: boolean;
  /** LPS plot lookups, pictures and map tiles from our copy of APCRDA's layers (spec 2026-12-15-apcrda-local-copy). On unless APCRDA_LOOKUP=false; needs a copy. */
  apcrdaLookup: boolean;
  /** APCRDA's ArcGIS services root for the sync. Unset means the sync's default (spec 2026-12-22-admin-system-page). */
  apcrdaGisRoot?: string;
  production: boolean;
  /** Public address of the website, used in links inside emails. */
  appUrl?: string;
  mailFrom?: string;
  resendApiKey?: string;
  smtpUrl?: string;
  /** The business WhatsApp number (digits with country code). Phone verification messages are sent to it. */
  whatsappNumber?: string;
  /** Where new enquiries and buyer requirements are emailed. Empty turns it off. */
  leadsEmail: string;
  /** Web push for sellers' new enquiries. Generate keys with `npx web-push generate-vapid-keys`. Empty turns push off. */
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  vapidSubject?: string;
  /** Optional: connect WhatsApp's webhook so verification is automatic instead of confirmed by the team. */
  whatsappVerifyToken?: string;
  whatsappAppSecret?: string;
  /** When true, posting listings also needs a phone number verified on WhatsApp (or confirmed by our team). */
  requirePhoneVerified: boolean;
}

export function loadConfig(): Config {
  if (prod && !process.env.DATABASE_URL) throw new ConfigError("DATABASE_URL is required in production");
  return {
    port: Number(process.env.PORT ?? 4000),
    jwtSecret: jwtSecret(),
    corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
    databaseUrl: process.env.DATABASE_URL || undefined,
    pgliteDir: process.env.PGLITE_DIR || "./.data/pglite",
    adminEmail: process.env.ADMIN_EMAIL || undefined,
    adminPassword: process.env.ADMIN_PASSWORD || undefined,
    rateLimit: true,
    // Sample listings are for local development; opt in explicitly in production.
    apcrdaLookup: process.env.APCRDA_LOOKUP !== "false",
    apcrdaGisRoot: process.env.APCRDA_GIS_ROOT || undefined,
    production: prod,
    appUrl: (process.env.APP_URL || (prod ? "" : "http://localhost:5173")).replace(/\/$/, "") || undefined,
    mailFrom: process.env.MAIL_FROM || undefined,
    resendApiKey: process.env.RESEND_API_KEY || undefined,
    smtpUrl: process.env.SMTP_URL || undefined,
    whatsappNumber: (process.env.WHATSAPP_NUMBER || "").replace(/\D/g, "") || undefined,
    leadsEmail: (process.env.LEADS_EMAIL ?? "info@propsara.com").trim(),
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY || undefined,
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || undefined,
    vapidSubject: (process.env.VAPID_SUBJECT ?? "mailto:info@propsara.com").trim(),
    whatsappVerifyToken: process.env.WHATSAPP_VERIFY_TOKEN || undefined,
    whatsappAppSecret: process.env.WHATSAPP_APP_SECRET || undefined,
    requirePhoneVerified: process.env.REQUIRE_PHONE_VERIFIED === "true",
    seedSamples: process.env.SEED_SAMPLES ? process.env.SEED_SAMPLES === "true" : !prod,
  };
}
