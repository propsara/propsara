import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { ZodError } from "zod";
import type { Db } from "./db.js";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface AuthUser {
  id: number;
  role: "user" | "admin";
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const signToken = (u: AuthUser, secret: string) =>
  jwt.sign({ role: u.role }, secret, { subject: String(u.id), expiresIn: "7d" });

/** Parses a Bearer token if present; routes decide whether it is required. */
export const authMiddleware = (secret: string) => (req: Request, _res: Response, next: NextFunction) => {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) return next();
  try {
    const p = jwt.verify(h.slice(7), secret) as jwt.JwtPayload;
    req.user = { id: Number(p.sub), role: p.role === "admin" ? "admin" : "user" };
    next();
  } catch {
    next(new HttpError(401, "Invalid or expired token"));
  }
};

export const requireAuth = (req: Request, _res: Response, next: NextFunction) =>
  req.user ? next() : next(new HttpError(401, "Sign in required"));

export const requireAdmin = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.role === "admin" ? next() : next(new HttpError(req.user ? 403 : 401, "Admin only"));

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: "Validation failed", details: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
}

export const parseId = (v: string | string[] | undefined): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, "Invalid id");
  return n;
};

/** Blocks actions that need a confirmed email address (posting, saving searches). Admins are exempt. */
export const requireVerified = (db: Db, alsoPhone = false) => async (req: Request, _res: Response, next: NextFunction) => {
  const u = (await db.query("SELECT email_verified, phone_verified, role FROM users WHERE id = $1", [req.user!.id])).rows[0];
  if (!u) return next(new HttpError(401, "Account no longer exists"));
  if (u.role !== "admin" && !u.email_verified) {
    return next(new HttpError(403, "Verify your email address first. Check your inbox for the link, or ask for a new one."));
  }
  if (u.role !== "admin" && alsoPhone && !u.phone_verified) {
    return next(new HttpError(403, "Verify your phone number first. We will text you a code from your account page."));
  }
  next();
};
