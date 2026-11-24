import "dotenv/config";
import { randomBytes } from "node:crypto";

const prod = process.env.NODE_ENV === "production";

function jwtSecret(): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (prod) throw new Error("JWT_SECRET is required in production");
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
}

export function loadConfig(): Config {
  return {
    port: Number(process.env.PORT ?? 4000),
    jwtSecret: jwtSecret(),
    corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
    databaseUrl: process.env.DATABASE_URL || undefined,
    pgliteDir: process.env.PGLITE_DIR || "./.data/pglite",
    adminEmail: process.env.ADMIN_EMAIL || undefined,
    adminPassword: process.env.ADMIN_PASSWORD || undefined,
    rateLimit: true,
  };
}
