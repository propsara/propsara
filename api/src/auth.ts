import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Db } from "./db.js";
import type { Config } from "./config.js";
import { HttpError, requireAuth, signToken } from "./http.js";

const registerInput = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8).max(100),
});
const loginInput = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(100) });

const publicUser = (u: any) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

export function authRouter(db: Db, cfg: Config) {
  const r = Router();

  r.post("/register", async (req, res) => {
    const d = registerInput.parse(req.body);
    const hash = await bcrypt.hash(d.password, 10);
    const { rows } = await db.query(
      "INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id, name, email, role",
      [d.email, d.name, hash]);
    if (!rows[0]) throw new HttpError(409, "An account with this email already exists");
    res.status(201).json({ token: signToken(rows[0], cfg.jwtSecret), user: publicUser(rows[0]) });
  });

  r.post("/login", async (req, res) => {
    const d = loginInput.parse(req.body);
    const u = (await db.query("SELECT * FROM users WHERE email = $1", [d.email])).rows[0];
    const ok = u && (await bcrypt.compare(d.password, u.password_hash));
    if (!ok) throw new HttpError(401, "Incorrect email or password");
    res.json({ token: signToken(u, cfg.jwtSecret), user: publicUser(u) });
  });

  r.get("/me", requireAuth, async (req, res) => {
    const u = (await db.query("SELECT id, name, email, role FROM users WHERE id = $1", [req.user!.id])).rows[0];
    if (!u) throw new HttpError(401, "Account no longer exists");
    res.json(publicUser(u));
  });

  return r;
}
