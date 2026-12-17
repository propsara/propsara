import { mkdirSync } from "node:fs";
import pg from "pg";
import { migrateLps } from "./lpsStore.js";

/** Queries on one connection: what a transaction's callback gets. */
export interface Tx {
  query<T = any>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<void>;
}

export interface Db extends Tx {
  /**
   * Runs `fn` in a transaction: every query on `tx` uses the same connection, between BEGIN and COMMIT,
   * and everything is rolled back if `fn` throws. Use this instead of separate db.query("BEGIN") and
   * db.query("COMMIT") calls, which a connection pool may run on different connections.
   */
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Neon/Postgres when a URL is given, otherwise embedded Postgres (PGlite). */
export async function openDb(databaseUrl?: string, dataDir?: string): Promise<Db> {
  if (databaseUrl) {
    const pool = new pg.Pool({ connectionString: databaseUrl, max: process.env.VERCEL ? 3 : 10 });
    return {
      query: (text, params) => pool.query(text, params as any[]) as any,
      exec: async (sql) => void (await pool.query(sql)),
      transaction: async (fn) => {
        const client = await pool.connect();
        let broken: Error | undefined;
        try {
          await client.query("BEGIN");
          const out = await fn({
            query: (text, params) => client.query(text, params as any[]) as any,
            exec: async (sql) => void (await client.query(sql)),
          });
          await client.query("COMMIT");
          return out;
        } catch (e) {
          // If even the rollback fails, the connection is unusable: release it as broken so the pool discards it.
          try { await client.query("ROLLBACK"); } catch (r) { broken = r as Error; }
          throw e;
        } finally {
          client.release(broken);
        }
      },
      close: () => pool.end(),
    };
  }
  // Loaded lazily so the deployed (Postgres-only) bundle never pulls in the embedded database.
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const lite = new PGlite(dataDir);
  await lite.waitReady;
  return {
    query: (text, params) => lite.query(text, params as any[]) as any,
    exec: async (sql) => void (await lite.exec(sql)),
    transaction: (fn) => lite.transaction((tx) => fn({
      query: (text, params) => tx.query(text, params as any[]) as any,
      exec: async (sql) => void (await tx.exec(sql)),
    })),
    close: () => lite.close(),
  };
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Email verification. Accounts that already existed when this was introduced count as verified.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'email_verified') THEN
    ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT false;
    UPDATE users SET email_verified = true;
  END IF;
END $$;
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
-- Phone is the sign-in name, so it must be unique. If old data has duplicates the index is skipped and the app still checks.
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS users_phone_uq ON users (phone) WHERE phone <> '';
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT false;
-- Whether the person sells as a dealer or as the owner. Everyone starts as a dealer.
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'dealer';
CREATE TABLE IF NOT EXISTS phone_verifications (
  user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS email_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL DEFAULT 'verify',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS plots (
  id SERIAL PRIMARY KEY,
  owner_id INT REFERENCES users(id) ON DELETE SET NULL,
  plot_code TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  village TEXT NOT NULL,
  type TEXT NOT NULL,
  facing TEXT NOT NULL,
  size_sq_yd INT NOT NULL,
  price_per_sq_yd INT NOT NULL,
  landmark TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  badge TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE plots ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
-- Whether a listing is on the market, separate from review status: active, inactive (hidden by the seller) or sold.
ALTER TABLE plots ADD COLUMN IF NOT EXISTS availability TEXT NOT NULL DEFAULT 'active';
ALTER TABLE plots ADD COLUMN IF NOT EXISTS sold_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS contact_views (
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seller_id INT NOT NULL,
  day DATE NOT NULL DEFAULT CURRENT_DATE,
  PRIMARY KEY (user_id, seller_id, day)
);
ALTER TABLE plots ADD COLUMN IF NOT EXISTS views INT NOT NULL DEFAULT 0;
ALTER TABLE plots ADD COLUMN IF NOT EXISTS bumped_at TIMESTAMPTZ;
-- Owners can keep the plot number private from everyone except themselves and admins.
ALTER TABLE plots ADD COLUMN IF NOT EXISTS hide_plot_code BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE plots ADD COLUMN IF NOT EXISTS approval_authority TEXT NOT NULL DEFAULT '';
ALTER TABLE plots ADD COLUMN IF NOT EXISTS approval_number TEXT NOT NULL DEFAULT '';
ALTER TABLE plots ADD COLUMN IF NOT EXISTS docs JSONB NOT NULL DEFAULT '{}';
ALTER TABLE plots ADD COLUMN IF NOT EXISTS verified_owner BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE plots ADD COLUMN IF NOT EXISTS verified_approval BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE plots ADD COLUMN IF NOT EXISTS verified_docs JSONB NOT NULL DEFAULT '{}';
UPDATE plots SET approved_at = created_at WHERE status = 'approved' AND approved_at IS NULL;
CREATE INDEX IF NOT EXISTS plots_status_idx ON plots(status, created_at DESC);
CREATE TABLE IF NOT EXISTS plot_photos (
  id SERIAL PRIMARY KEY,
  plot_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  content_type TEXT NOT NULL,
  data BYTEA NOT NULL,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plot_photos_plot_idx ON plot_photos(plot_id, position);
CREATE TABLE IF NOT EXISTS saved_searches (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  query JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Copies of APCRDA's live answers and pictures, replaced by our own copy of its layers (spec 2026-12-15-apcrda-local-copy, D5).
-- lps_blocks held block outlines for wide views, which now draw the plots themselves (spec 2026-12-15-apcrda-local-copy, D9).
DROP TABLE IF EXISTS apcrda_cache, apcrda_snapshots, lps_blocks;
CREATE TABLE IF NOT EXISTS search_alerts (
  id SERIAL PRIMARY KEY,
  saved_search_id INT NOT NULL REFERENCES saved_searches(id) ON DELETE CASCADE,
  plot_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  UNIQUE (saved_search_id, plot_id)
);
ALTER TABLE search_alerts ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'new';
ALTER TABLE search_alerts ADD COLUMN IF NOT EXISTS history_id INT;
ALTER TABLE search_alerts ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';
-- One plot can now alert a search twice (when listed, and again on a price drop), so the old one-per-plot rule goes.
ALTER TABLE search_alerts DROP CONSTRAINT IF EXISTS search_alerts_saved_search_id_plot_id_key;
CREATE TABLE IF NOT EXISTS plot_price_history (
  id SERIAL PRIMARY KEY,
  plot_id INT NOT NULL REFERENCES plots(id) ON DELETE CASCADE,
  price_per_sq_yd INT NOT NULL,
  size_sq_yd INT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plot_price_history_idx ON plot_price_history(plot_id, recorded_at);
-- Listings that existed before price history started get their current price as the first entry.
INSERT INTO plot_price_history (plot_id, price_per_sq_yd, size_sq_yd, recorded_at)
  SELECT p.id, p.price_per_sq_yd, p.size_sq_yd, p.created_at FROM plots p
  WHERE NOT EXISTS (SELECT 1 FROM plot_price_history h WHERE h.plot_id = p.id);
DROP TABLE IF EXISTS favorites;
CREATE TABLE IF NOT EXISTS enquiries (
  id SERIAL PRIMARY KEY,
  plot_id INT REFERENCES plots(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS buyer_requirements (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  requirement TEXT NOT NULL,
  budget_max BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- The seller's follow-up on an enquiry: where it stands and a private note.
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'new';
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
-- Browser push subscriptions, one per browser.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- When the person agreed to be contacted about the enquiry.
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS consent_at TIMESTAMPTZ;
ALTER TABLE buyer_requirements ADD COLUMN IF NOT EXISTS consent_at TIMESTAMPTZ;
-- A lead is either a written enquiry or a signed-in buyer who revealed the seller's number ('view'). One view lead per buyer and plot.
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'enquiry';
ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS user_id INT REFERENCES users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS enquiries_view_once ON enquiries(user_id, plot_id) WHERE source = 'view';
`;

export async function migrate(db: Db): Promise<void> {
  await db.exec(SCHEMA);
  await migrateLps(db);
}
