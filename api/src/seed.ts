import bcrypt from "bcryptjs";
import type { Db } from "./db.js";
import type { Config } from "./config.js";

const SAMPLE = [
  ["East-facing residential plot", "Mandadam", "Residential", "East", 200, 42000, "Near Secretariat", 16.5155, 80.5176, "JUST LISTED"],
  ["Corner commercial plot", "Thullur", "Commercial", "North", 300, 58000, "Near Main Road", 16.5016, 80.5007, "HIGH DEMAND"],
  ["Residential plot near university", "Velagapudi", "Residential", "West", 150, 36000, "Near University", 16.5242, 80.5321, "NEW THIS WEEK"],
  ["Budget residential plot", "Rayapudi", "Residential", "South", 120, 24000, "Near Highway", 16.5391, 80.5412, "AVAILABLE NOW"],
  ["Premium commercial plot", "Mandadam", "Commercial", "East", 500, 60000, "Near Secretariat", 16.5128, 80.5149, "HIGH DEMAND"],
  ["North-facing residential plot", "Thullur", "Residential", "North", 240, 38000, "Near School", 16.4983, 80.4961, "AVAILABLE NOW"],
  ["Spacious residential plot", "Velagapudi", "Residential", "East", 400, 34000, "Near University", 16.5268, 80.5355, "AVAILABLE NOW"],
  ["Highway-facing commercial plot", "Rayapudi", "Commercial", "West", 350, 47000, "Near Highway", 16.5417, 80.5388, "JUST LISTED"],
] as const;

export async function seed(db: Db, cfg: Config): Promise<void> {
  if (cfg.adminEmail && cfg.adminPassword) {
    const hash = await bcrypt.hash(cfg.adminPassword, 10);
    await db.query(
      `INSERT INTO users (email, name, password_hash, role, email_verified) VALUES ($1, 'Admin', $2, 'admin', true)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin', email_verified = true`,
      [cfg.adminEmail.toLowerCase(), hash],
    );
  }
  if (!cfg.seedSamples) return;
  const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM plots");
  if (rows[0].n > 0) return;
  for (const [i, s] of SAMPLE.entries()) {
    const code = `SP-${s[1].slice(0, 3).toUpperCase()}-${String(1000 + i)}`;
    await db.query(
      `INSERT INTO plots (plot_code, title, village, type, facing, size_sq_yd, price_per_sq_yd, landmark, lat, lng, badge, description, status, approved_at)
       VALUES ($11,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Sample listing. Replace with real inventory.','approved', now())`,
      [...s, code],
    );
    await db.query("INSERT INTO plot_price_history (plot_id, price_per_sq_yd, size_sq_yd) SELECT id, price_per_sq_yd, size_sq_yd FROM plots WHERE plot_code = $1", [code]);
  }
}
