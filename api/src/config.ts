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
  /** Plot-code lookup against APCRDA's public GIS service. Off unless explicitly enabled. */
  apcrdaLookup: boolean;
  apcrdaBase: string;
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
    apcrdaLookup: process.env.APCRDA_LOOKUP === "true",
    apcrdaBase: process.env.APCRDA_BASE || "https://gis.apcrda.org/server/rest/services/APCRDAGIS/ONLINEGISMAP/MapServer/7",
    seedSamples: process.env.SEED_SAMPLES ? process.env.SEED_SAMPLES === "true" : !prod,
  };
}
